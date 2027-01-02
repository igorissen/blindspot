import { signal } from '@angular/core';
import type { Theme, TrackDetails } from '@blindspot/shared';
import type { HostAudio } from './host-audio';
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
 * shipped file when Spotify can't. Nothing plays until the Host's first click unlocks the page's
 * audio, nor while the Host has turned the music off.
 */
export class ThemePlayer {
  private readonly heardTrack = signal<TrackDetails | null>(null);
  /** What the Theme playing is heard as, for the Host Console to show: `null` while none is. */
  readonly heard = this.heardTrack.asReadonly();
  private cue: ThemeCue | null = null;
  /** The key of a cue silenced for a Round: it stays silent until the cue changes or resumes. */
  private silencedKey: string | null = null;
  private enabled = true;
  private unlocked = false;
  /** Whether the Host Console closed: no Theme plays again. */
  private stopped = false;
  /** The key of the cue playing, or starting, `null` for none. */
  private wanted: string | null = null;
  /** What may be heard now, to fade out before the next sound. */
  private sounding: 'spotify' | 'file' | null = null;
  /** The switches from one cue to the next, one after another. */
  private work: Promise<void> = Promise.resolve();
  private switching = 0;
  /** Cancels the waits of the switch in progress, whose cue is no longer wanted. */
  private cancel: () => void = () => undefined;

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
    if (this.unlocked) return;
    this.unlocked = true;
    this.update();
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
    if (!cue || this.stopped || !this.enabled || !this.unlocked) return null;
    if (cue.key === this.silencedKey) return null;
    return cue;
  }

  /** Switches to the target cue if it changed: returns the work until then, `null` when idle. */
  private update(): Promise<void> | null {
    const target = this.target();
    const key = target?.key ?? null;
    if (key !== this.wanted) {
      this.wanted = key;
      this.cancel();
      let cancelled = false;
      const abort = new Promise<void>((resolve) => {
        this.cancel = () => {
          cancelled = true;
          resolve();
        };
      });
      this.switching++;
      this.work = this.work
        .then(() => this.switchTo(target, () => cancelled, abort))
        .catch((error: unknown) => console.error('A Theme failed to play', error))
        .finally(() => this.switching--);
    }
    return this.switching > 0 || this.sounding ? this.work : null;
  }

  /**
   * Fades out what plays, then starts `target` once nothing plays here: a switch whose cue is no
   * longer wanted stops waiting, and leaves what it started to the next switch to fade.
   */
  private async switchTo(
    target: ThemeCue | null,
    cancelled: () => boolean,
    abort: Promise<void>,
  ): Promise<void> {
    await this.quiet();
    if (!target || cancelled()) return;
    await Promise.race([this.audio.whenSilent(), abort]);
    if (cancelled()) return;
    if (target.theme === 'results') {
      await Promise.race([sleep(DRUMROLL_GAP_MS), abort]);
      if (cancelled()) return;
      this.play('file', DRUMROLL.details);
      const drumroll = this.files
        .playOnce(DRUMROLL.src)
        .catch((error: unknown) => console.error('The drumroll failed to play', error));
      await Promise.race([drumroll, abort]);
      if (cancelled()) return;
      this.play(null, null);
    }
    this.sounding = 'spotify';
    try {
      this.heardTrack.set(await this.audio.playTheme(target.trackId));
      return;
    } catch {
      // Spotify can't play it here, as under the fake music source: its file plays instead.
      this.play(null, null);
    }
    if (cancelled()) return;
    const file = FALLBACK_FILES[target.theme];
    this.play('file', file.details);
    try {
      await this.files.loop(file.src);
    } catch (error) {
      console.error(`The ${target.theme} Theme’s file failed to play`, error);
      this.play(null, null);
    }
  }

  /** Fades out whatever Theme plays, and pauses it. */
  private async quiet(): Promise<void> {
    if (this.sounding === 'spotify') await this.audio.fadeOut(THEME_FADE_MS);
    if (this.sounding === 'file') await this.files.fadeOut(THEME_FADE_MS);
    this.play(null, null);
  }

  private play(sounding: 'spotify' | 'file' | null, heard: TrackDetails | null): void {
    this.sounding = sounding;
    this.heardTrack.set(heard);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
