import type { InferOutput } from 'valibot';
import type { CommandSchema, DisplayAuthSchema } from './server.js';

/** The three displays Blindspot serves, by the path each one is opened at. */
export const DISPLAYS = ['host', 'board', 'play'] as const;

export type Display = (typeof DISPLAYS)[number];

/** The states a Session moves through (ADR 0003). */
export type Phase = 'setup' | 'joining' | 'round' | 'reveal' | 'results';

/** What a display sends in the Socket.IO handshake `auth` to say which display it is. */
export type DisplayAuth = InferOutput<typeof DisplayAuthSchema>;

/** The commands a display sends on the `command` event. */
export type Command = InferOutput<typeof CommandSchema>;

/** The server's acknowledgement of a command. */
export type CommandAck = { ok: true } | { ok: false; error: string };

/** Fields every snapshot carries. `serverNow` lets a display line its countdown up with the server's clock. */
interface SnapshotBase {
  phase: Phase;
  serverNow: number;
}

/** A Playlist the Host can pick, as the music source lists it. */
export interface PlaylistSummary {
  id: string;
  name: string;
  /** Every item in the Playlist, including those a load would skip. */
  itemCount: number;
}

/** The Playlists offered on the Host Console Setup screen, once the Host Console has asked for them. */
export type PlaylistList =
  | { status: 'loading' }
  | { status: 'listed'; playlists: PlaylistSummary[] }
  | { status: 'failed'; error: string };

/**
 * The Playlist the Host picked. Once loaded it shows how many tracks the
 * Session can play and how many were skipped (unplayable tracks, episodes,
 * local files). It is locked from *Start Session* until *Back to Setup*.
 */
export type PlaylistPick =
  | { status: 'loading'; id: string }
  | { status: 'loaded'; id: string; name: string; loadedCount: number; skippedCount: number }
  | { status: 'failed'; id: string; error: string };

/**
 * Whether the Host has signed in to the `MusicSource`. The in-memory fake needs
 * no sign-in. After a failed sign-in, `error` says why, for the Host Console to show.
 */
export type SignIn =
  { status: 'notNeeded' } | { status: 'signedOut'; error: string | null } | { status: 'signedIn' };

export interface HostSnapshot extends SnapshotBase {
  signIn: SignIn;
  /** `null` until the Host Console asks for the Playlists. */
  playlists: PlaylistList | null;
  playlist: PlaylistPick | null;
}

export type BoardSnapshot = SnapshotBase;
export type PlayerSnapshot = SnapshotBase;

/** The snapshot each display receives on the `snapshot` event, filtered for its role. */
export interface SnapshotFor {
  host: HostSnapshot;
  board: BoardSnapshot;
  play: PlayerSnapshot;
}

/** Socket.IO event names. */
export const COMMAND_EVENT = 'command';
export const SNAPSHOT_EVENT = 'snapshot';
