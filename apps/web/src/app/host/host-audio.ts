import { computed, InjectionToken, type Signal, signal } from '@angular/core';
import type { SignIn, TrackDetails } from '@blindspot/shared';
import { SpotifyHostAudio } from './spotify-host-audio';

/**
 * The audio player in the Host Console, where the Session's audio plays (ADR 0002).
 * Named for the audio, not "player", which the glossary keeps for a person.
 * The server starts each track; this tells it when the track is actually playing,
 * which is when the Round's timer starts.
 */
export interface HostAudio {
  /**
   * Why the audio can never start here until the Host fixes it outside Blindspot, `null` while
   * nothing stops it: Spotify refused their account (`premium`), or this browser, or this address,
   * can't play Spotify (`browser`).
   */
  readonly failure: Signal<HostAudioFailure | null>;
  /**
   * Called with each snapshot's sign-in: readies the audio for the music source the server runs,
   * once the Host has signed in to it.
   */
  connect(signIn: SignIn): void;
  /**
   * Calls `listener` each time the audio stops working mid-Session, with why, worded for the Host:
   * the server then stops the music, with its "Music stopped" banner.
   */
  onStop(listener: (reason: string) => void): void;
  /**
   * Called on *Reconnect*, before the server tries the music source again: readies the audio again
   * if it stopped or failed. Resolves `true` once it can play, `false` if it failed again, which
   * stops the music again or shows a `failure`.
   */
  reconnect(): Promise<boolean>;
  /** Called inside the Host's *Start Round* click: browsers let a page play audio only after one. */
  unlock(): void;
  /** Sets how loud the track plays, from 0 (silent) to 1 (full), without pausing it. */
  setVolume(volume: number): void;
  /**
   * Resolves once the track the server started, `trackId`, is playing here. A Round may try more
   * than one track before one plays: the server skips each that fails.
   */
  whenPlaying(trackId: string): Promise<void>;
  /**
   * Plays a Theme's Spotify track here, whole and on repeat (ADR 0006), and resolves with what is
   * heard once it plays. It rejects when Spotify can't play it, or as soon as `signal` aborts: the
   * Theme's file plays instead. `onLost` is called at most once, should Spotify fail while the Theme
   * plays, before it fades out. After either, the Theme may still sound until `whenSilent` resolves.
   */
  playTheme(trackId: string, signal?: AbortSignal, onLost?: () => void): Promise<TrackDetails>;
  /**
   * Fades what plays here out over `ms`, then pauses it, with the volume set back for the next
   * track: nothing plays here once it resolves.
   */
  fadeOut(ms: number): Promise<void>;
  /**
   * Resolves once nothing plays here, such as once the Round's track has paused at its Reveal. A
   * track buffering is not silent, as it plays on by itself, nor is a Theme given up on that may
   * still start. It never resolves while a track can't be paused: silence, rather than two sounds.
   */
  whenSilent(): Promise<void>;
}

/** Why the Host Console's audio can't start: see `HostAudio.failure`. */
export type HostAudioFailure = 'premium' | 'browser';

/**
 * The audio under `MUSIC_SOURCE=fake`: it plays no sound, and its track is playing as soon as it is
 * asked for. It plays no Theme's Spotify track, so the Themes play their files.
 */
export const fakeHostAudio: HostAudio = {
  failure: signal(null).asReadonly(),
  connect: () => undefined,
  onStop: () => undefined,
  reconnect: () => Promise.resolve(true),
  unlock: () => undefined,
  setVolume: () => undefined,
  whenPlaying: () => Promise.resolve(),
  playTheme: () => Promise.reject(new Error('The fake music source plays no Spotify track')),
  fadeOut: () => Promise.resolve(),
  whenSilent: () => Promise.resolve(),
};

/**
 * The Host Console's audio for whichever music source the server runs, which the first snapshot's
 * sign-in tells: the fake needs none (`notNeeded`), Spotify does. Until then no track can play.
 */
export function musicSourceAudio(
  spotify: () => HostAudio = () => new SpotifyHostAudio(),
): HostAudio {
  // A signal, so `failure` follows the source's own once the first snapshot picks it.
  const source = signal<HostAudio | undefined>(undefined);
  let volume = 1;
  const stopListeners: ((reason: string) => void)[] = [];
  return {
    failure: computed(() => source()?.failure() ?? null),
    onStop: (listener) => stopListeners.push(listener),
    reconnect: () => source()?.reconnect() ?? Promise.resolve(true),
    connect(signIn) {
      let current = source();
      if (!current) {
        current = signIn.status === 'notNeeded' ? fakeHostAudio : spotify();
        current.setVolume(volume);
        current.onStop((reason) => stopListeners.forEach((listener) => listener(reason)));
        source.set(current);
      }
      current.connect(signIn);
    },
    unlock: () => source()?.unlock(),
    setVolume(next) {
      volume = next;
      source()?.setVolume(next);
    },
    whenPlaying: (trackId) =>
      source()?.whenPlaying(trackId) ?? Promise.reject(new Error('No music source is known yet')),
    playTheme: (trackId, signal, onLost) =>
      source()?.playTheme(trackId, signal, onLost) ??
      Promise.reject(new Error('No music source is known yet')),
    fadeOut: (ms) => source()?.fadeOut(ms) ?? Promise.resolve(),
    whenSilent: () => source()?.whenSilent() ?? Promise.resolve(),
  };
}

/** The Host Console's audio. Specs swap in one they control. */
export const HOST_AUDIO = new InjectionToken<HostAudio>('HostAudio', {
  providedIn: 'root',
  factory: () => musicSourceAudio(),
});
