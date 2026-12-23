import { InjectionToken } from '@angular/core';

/**
 * The player in the Host Console, where the Session's audio plays (ADR 0002).
 * The server starts each track; this tells it when the track is actually playing,
 * which is when the Round's timer starts.
 */
export interface HostPlayer {
  /** Called inside the Host's *Start Round* click: browsers let a page play audio only after one. */
  unlock(): void;
  /** Resolves once the track the server started for `round` is playing here. */
  whenPlaying(round: number): Promise<void>;
}

/** The player under `MUSIC_SOURCE=fake`: it plays no sound, and its track is playing as soon as it is asked for. */
export const fakeHostPlayer: HostPlayer = {
  unlock: () => undefined,
  whenPlaying: () => Promise.resolve(),
};

/** The Host Console's player. Only the fake exists for now: the Spotify player comes with #59. */
export const HOST_PLAYER = new InjectionToken<HostPlayer>('HostPlayer', {
  providedIn: 'root',
  factory: () => fakeHostPlayer,
});
