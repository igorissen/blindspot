import type { PlaylistSummary, SignIn, Theme } from '@blindspot/shared';

/**
 * The one seam between Blindspot and where its music comes from (ADR 0001):
 * Spotify in a real Session, an in-memory fake under `MUSIC_SOURCE=fake`.
 * Nothing outside an implementation knows which one is running.
 */
export interface MusicSource {
  /** Whether the Host has signed in, as the Host Console shows it. */
  signIn(): SignIn;
  /**
   * Each Theme's tracks, fixed in the code (ADR 0006): a Session plays one of each, picked at random
   * when it is created. The Host Console plays them, and never as a Round.
   */
  readonly themeTracks: ThemeTrackLists;
  /** The Playlists the Host can pick. */
  listPlaylists(): Promise<PlaylistSummary[]>;
  /**
   * Every item of one Playlist, playable or not: the Session core decides what to skip.
   * `reference` is a listed Playlist's id or a link the Host pasted, which only the source can read.
   */
  loadPlaylist(reference: string): Promise<LoadedPlaylist>;
  /** Plays a track on the Host Console from `offsetMs` into it. */
  play(trackId: string, offsetMs: number): Promise<void>;
  pause(): Promise<void>;
  /**
   * Tries the source again after it stopped, such as once the Host has signed in again: resolves
   * once it works, and rejects with a `MusicStoppedError` while it still fails.
   */
  reconnect(): Promise<void>;
}

export const MUSIC_SOURCE = Symbol('MusicSource');

/** Each Theme's tracks, by the ids the music source plays them by. */
export type ThemeTrackLists = Readonly<Record<Theme, readonly string[]>>;

/**
 * A failure the Host can act on, such as a Playlist the source can't read or
 * an account without Premium: its message is shown on the Host Console as it is.
 * Any other error a source throws is logged, and the Host sees a generic message.
 */
export class MusicSourceError extends Error {}

/**
 * A failure of the source itself rather than of one track, such as the Host's sign-in running out:
 * every track would fail until it works again. A `play` or `pause` that throws it stops the music,
 * and the Host Console shows "Music stopped" until a `reconnect` works.
 */
export class MusicStoppedError extends Error {}

/** A track a Round can play. Only the Host Console sees it before its Reveal (ADR 0003). */
export interface Track {
  id: string;
  title: string;
  /** Every credited artist, in credit order. */
  artists: string[];
  durationMs: number;
  coverUrl: string | null;
}

/**
 * One entry of a Playlist. Only a playable track can be played in a Round. An
 * `unavailable` entry is one the source no longer has, such as a track removed from its catalogue.
 */
export type PlaylistItem =
  | { kind: 'track'; playable: boolean; track: Track }
  | { kind: 'episode' }
  | { kind: 'localFile' }
  | { kind: 'unavailable' };

export interface LoadedPlaylist {
  id: string;
  name: string;
  items: PlaylistItem[];
}
