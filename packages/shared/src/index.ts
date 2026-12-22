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

export type HostSnapshot = SnapshotBase;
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
