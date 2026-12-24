import { InjectionToken } from '@angular/core';
import type { SignIn } from '@blindspot/shared';
import { SpotifyHostAudio } from './spotify-host-audio';

/**
 * The audio player in the Host Console, where the Session's audio plays (ADR 0002).
 * Named for the audio, not "player", which the glossary keeps for a person.
 * The server starts each track; this tells it when the track is actually playing,
 * which is when the Round's timer starts.
 */
export interface HostAudio {
  /**
   * Called with each snapshot's sign-in: readies the audio for the music source the server runs,
   * once the Host has signed in to it.
   */
  connect(signIn: SignIn): void;
  /** Called inside the Host's *Start Round* click: browsers let a page play audio only after one. */
  unlock(): void;
  /** Sets how loud the track plays, from 0 (silent) to 1 (full), without pausing it. */
  setVolume(volume: number): void;
  /**
   * Resolves once the track the server started, `trackId`, is playing here. A Round may try more
   * than one track before one plays: the server skips each that fails.
   */
  whenPlaying(trackId: string): Promise<void>;
}

/** The audio under `MUSIC_SOURCE=fake`: it plays no sound, and its track is playing as soon as it is asked for. */
export const fakeHostAudio: HostAudio = {
  connect: () => undefined,
  unlock: () => undefined,
  setVolume: () => undefined,
  whenPlaying: () => Promise.resolve(),
};

/**
 * The Host Console's audio for whichever music source the server runs, which the first snapshot's
 * sign-in tells: the fake needs none (`notNeeded`), Spotify does. Until then no track can play.
 */
export function musicSourceAudio(
  spotify: () => HostAudio = () => new SpotifyHostAudio(),
): HostAudio {
  let source: HostAudio | undefined;
  let volume = 1;
  return {
    connect(signIn) {
      if (!source) {
        source = signIn.status === 'notNeeded' ? fakeHostAudio : spotify();
        source.setVolume(volume);
      }
      source.connect(signIn);
    },
    unlock: () => source?.unlock(),
    setVolume(next) {
      volume = next;
      source?.setVolume(next);
    },
    whenPlaying: (trackId) =>
      source
        ? source.whenPlaying(trackId)
        : Promise.reject(new Error('No music source is known yet')),
  };
}

/** The Host Console's audio. Specs swap in one they control. */
export const HOST_AUDIO = new InjectionToken<HostAudio>('HostAudio', {
  providedIn: 'root',
  factory: () => musicSourceAudio(),
});
