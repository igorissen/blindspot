import { InjectionToken } from '@angular/core';

/**
 * The audio player in the Host Console, where the Session's audio plays (ADR 0002).
 * Named for the audio, not "player", which the glossary keeps for a person.
 * The server starts each track; this tells it when the track is actually playing,
 * which is when the Round's timer starts.
 */
export interface HostAudio {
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
  unlock: () => undefined,
  setVolume: () => undefined,
  whenPlaying: () => Promise.resolve(),
};

/** The Host Console's audio. Only the fake exists for now: the Spotify Web Playback SDK player comes with #59. */
export const HOST_AUDIO = new InjectionToken<HostAudio>('HostAudio', {
  providedIn: 'root',
  factory: () => fakeHostAudio,
});
