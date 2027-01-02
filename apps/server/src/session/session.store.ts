import type { Display, PlayerToken, SnapshotFor } from '@blindspot/shared';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from './clock.js';
import {
  decide,
  type Decision,
  initialSession,
  isPlayer,
  type Revocation,
  revocationOf,
  type SessionCommand,
  type SessionState,
} from './core/session.js';
import { type SnapshotContext, snapshotFor } from './core/snapshots.js';

/** The Join URL, see `joinUrlFrom`. */
export const JOIN_URL = Symbol('JOIN_URL');

/** Holds the one in-memory Session (ADR 0004) and feeds it the time. */
@Injectable()
export class SessionStore {
  /** Seeded once per server, so each run shuffles the Playlist differently. */
  private state: SessionState = initialSession(Math.floor(Math.random() * 2 ** 32));

  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(JOIN_URL) private readonly joinUrl: string,
  ) {}

  /** Applies a command and returns the effects left to carry out, and any refusal to answer with. */
  dispatch(command: SessionCommand): Omit<Decision, 'state'> {
    const { state, ...outcome } = decide(this.state, command, this.clock.now());
    this.state = state;
    return outcome;
  }

  /** `display`'s snapshot, with what the music source says: its sign-in and its Theme tracks. */
  snapshotFor<D extends Display>(
    display: D,
    music: Pick<SnapshotContext, 'signIn' | 'themeTracks'>,
    playerToken?: PlayerToken,
  ): SnapshotFor[D] {
    const context = { ...music, now: this.clock.now(), joinUrl: this.joinUrl };
    return snapshotFor(this.state, display, context, playerToken);
  }

  /** Whether a Player with this token exists in the Session: a reconnect is accepted only then. */
  hasPlayer(token: PlayerToken): boolean {
    return isPlayer(this.state.players, token);
  }

  /** Why the Session revoked this token: its Player was removed or rejoined elsewhere. */
  revocationOf(token: PlayerToken): Revocation | undefined {
    return revocationOf(this.state, token);
  }
}
