import type { PlaylistSummary, SignIn } from '@blindspot/shared';

/**
 * The one seam between Blindspot and where its music comes from (ADR 0001):
 * Spotify in a real Session, an in-memory fake under `MUSIC_SOURCE=fake`.
 * Nothing outside an implementation knows which one is running.
 */
export interface MusicSource {
  /** Whether the Host has signed in, as the Host Console shows it. */
  signIn(): SignIn;
  /** The Playlists the Host can pick. */
  listPlaylists(): Promise<PlaylistSummary[]>;
  /** Every item of one Playlist, playable or not: the Session core decides what to skip. */
  loadPlaylist(playlistId: string): Promise<LoadedPlaylist>;
  /** Plays a track on the Host Console from `offsetMs` into it. */
  play(trackId: string, offsetMs: number): Promise<void>;
  pause(): Promise<void>;
}

export const MUSIC_SOURCE = Symbol('MusicSource');

/** A track a Round can play. Only the Host Console sees it before its Reveal (ADR 0003). */
export interface Track {
  id: string;
  title: string;
  /** Every credited artist, in credit order. */
  artists: string[];
  durationMs: number;
  coverUrl: string | null;
}

/** One entry of a Playlist. Only a playable track can be played in a Round. */
export type PlaylistItem =
  { kind: 'track'; playable: boolean; track: Track } | { kind: 'episode' } | { kind: 'localFile' };

export interface LoadedPlaylist {
  id: string;
  name: string;
  items: PlaylistItem[];
}
