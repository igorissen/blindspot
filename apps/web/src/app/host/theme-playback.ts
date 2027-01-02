import { signal } from '@angular/core';
import type { Theme, TrackDetails } from '@blindspot/shared';
import type { HostAudio } from './host-audio';
import { sleep, unlessAborted } from './fade';
import { DRUMROLL, FALLBACK_FILES, type ThemeFiles } from './theme-files';

/** The Theme the Host Console should play now, with its Spotify track in the Session. */
export interface ThemeCue {
  theme: Theme;
  trackId: string;
  /**
   * Which time the Theme plays: the same key is the same play, so it carries on, as through a Host
   * Call; another, such as the next Round's Reveal, starts it afresh.
   */
  key: string;
}

/** What the Themes need of the Host Console's audio: its Spotify player. */
export type ThemeAudio = Pick<HostAudio, 'playTheme' | 'fadeOut' | 'whenSilent'>;

/** How long a Theme fades out before the next sound: about half a second (#145). */
export const THEME_FADE_MS = 500;

/** The near-silence between the Reveal Theme pausing and the Results Theme's drumroll. */
export const DRUMROLL_GAP_MS = 600;

/**
 * Plays the Themes on the Host Console (ADR 0006), never two sounds at once: each sound fades out
 * and pauses before the next starts, a Theme waits for the Round's track to pause, and the Results
 * Theme's drumroll waits for the Reveal Theme to fade out. A Theme plays its Spotify track, or its
 * shipped file when Spotify can't, or fails while it plays. Nothing plays until the Host's first
 * click unlocks the page's audio, nor while the Host has turned the music off.
 */
export class ThemePlayback {
  private readonly heardTrack = signal<TrackDetails | null>(null);
  /**
   * The Spotify track the Theme plays, for the Host Console to show as any other (ADR 0001): `null`
   * while none plays, or while a shipped file does, which the app never names (#145).
   */
  readonly heard = this.heardTrack.asReadonly();
  private cue: ThemeCue | null = null;
  /** The key of a cue silenced for a Round: it stays silent until the cue changes or resumes. */
  private silencedKey: string | null = null;
  private enabled = true;
  private isUnlocked = false;
  /** Whether the Host Console closed: no Theme plays again. */
  private stopped = false;
  /** The key of the cue playing, or starting, `null` for none. */
  private wanted: string | null = null;
  /** What may be heard now, to fade out before the next sound. */
  private sounding: Sounding | null = null;
  /** The switches from one cue to the next, one after another. */
  private work: Promise<void> = Promise.resolve();
  private switching = 0;
  /** Cancels the waits of the switch in progress, whose cue is no longer wanted. */
  private cancel = new AbortController();

  constructor(
    private readonly audio: ThemeAudio,
    private readonly files: ThemeFiles,
  ) {}

  /** Cues the Theme the Session is at, or none. A cue that goes lets a silenced one play again. */
  setCue(cue: ThemeCue | null): void {
    if (!cue) this.silencedKey = null;
    this.cue = cue;
    this.update();
  }

  /** The Host's Music toggle: off silences every Theme, and on plays the cued one again. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.update();
  }

  /** Called on the Host's clicks: browsers let a page play audio only after one. */
  unlock(): void {
    if (this.isUnlocked) return;
    this.isUnlocked = true;
    this.files.prime(DRUMROLL);
    this.update();
  }

  /** Whether a click of the Host's has let the Themes play. */
  get unlocked(): boolean {
    return this.isUnlocked;
  }

  setVolume(volume: number): void {
    this.files.setVolume(volume);
  }

  /**
   * Fades the cued Theme out for a Round, which then starts: it resolves once nothing plays, or is
   * `null` when nothing does already, so the Round can start at once.
   */
  silence(): Promise<void> | null {
    this.silencedKey = this.cue?.key ?? null;
    return this.update();
  }

  /** Fades the Theme out for good, as the Host Console closes. */
  stop(): void {
    this.stopped = true;
    this.update();
  }

  /** Plays the silenced Theme again: the Round did not start. */
  resume(): void {
    this.silencedKey = null;
    this.update();
  }

  private target(): ThemeCue | null {
    const { cue } = this;
    if (!cue || this.stopped || !this.enabled || !this.isUnlocked) return null;
    if (cue.key === this.silencedKey) return null;
    return cue;
  }

  /** Switches to the target cue if it changed: returns the work until then, `null` when idle. */
  private update(): Promise<void> | null {
    const target = this.target();
    const key = target?.key ?? null;
    if (key !== this.wanted) {
      this.wanted = key;
      this.cancel.abort();
      const { signal } = (this.cancel = new AbortController());
      this.enqueue(() => this.switchTo(target, signal));
    }
    return this.switching > 0 || this.sounding ? this.work : null;
  }

  /** Runs `change` once the changes before it are done, so two never overlap. */
  private enqueue(change: () => Promise<void>): void {
    this.switching++;
    this.work = this.work
      .then(change)
      .catch((error: unknown) => console.error('A Theme failed to play', error))
      .finally(() => this.switching--);
  }

  /**
   * Fades out what plays, then starts `target` once nothing plays here. A switch whose cue is no
   * longer wanted, `signal` aborted, stops waiting, and leaves what it started to the next to fade.
   */
  private async switchTo(target: ThemeCue | null, signal: AbortSignal): Promise<void> {
    await this.quiet();
    if (!target || signal.aborted) return;
    await untilAborted(this.audio.whenSilent(), signal);
    if (signal.aborted) return;
    if (target.theme === 'results') {
      await untilAborted(sleep(DRUMROLL_GAP_MS), signal);
      // Asked again: a track may have started during the gap.
      await untilAborted(this.audio.whenSilent(), signal);
      if (signal.aborted) return;
      this.note('file');
      const drumroll = this.files
        .playOnce(DRUMROLL)
        .catch((error: unknown) => console.error('The drumroll failed to play', error));
      await untilAborted(drumroll, signal);
      if (signal.aborted) return;
      this.note(null);
    }
    // Spotify failing while the Theme plays hands it over to its file, unless no longer wanted then.
    const onLost = () => this.enqueue(() => this.playFile(target.theme, signal));
    try {
      this.note('spotify', await this.audio.playTheme(target.trackId, signal, onLost));
    } catch {
      // Spotify can't play it here, as under the fake music source, or it is no longer wanted.
      await this.playFile(target.theme, signal);
    }
  }

  /** Loops the Theme's shipped file, in place of its Spotify track, once that is silent. */
  private async playFile(theme: Theme, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    this.heardTrack.set(null);
    await untilAborted(this.audio.whenSilent(), signal);
    if (signal.aborted) return;
    this.note('file');
    try {
      await this.files.loop(FALLBACK_FILES[theme]);
    } catch (error) {
      console.error(`The ${theme} Theme’s file failed to play`, error);
      this.note(null);
    }
  }

  /** Fades out whatever Theme plays, and pauses it. */
  private async quiet(): Promise<void> {
    if (this.sounding === 'spotify') await this.audio.fadeOut(THEME_FADE_MS);
    if (this.sounding === 'file') await this.files.fadeOut(THEME_FADE_MS);
    this.note(null);
  }

  /** Notes what may be heard now, and its Spotify track for the Host Console to show, if it is one. */
  private note(sounding: Sounding | null, heard: TrackDetails | null = null): void {
    this.sounding = sounding;
    this.heardTrack.set(heard);
  }
}

/** Where a Theme is heard from: its Spotify track, or a shipped file. */
type Sounding = 'spotify' | 'file';

/** Resolves once `promise` settles, or as soon as `signal` aborts. */
function untilAborted(promise: Promise<unknown>, signal: AbortSignal): Promise<void> {
  return unlessAborted(promise, signal).then(
    () => undefined,
    () => undefined,
  );
}
