import type { Display, SignIn, SnapshotFor } from '@blindspot/shared';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from './clock.js';
import {
  decide,
  type Effect,
  initialSession,
  type SessionCommand,
  type SessionState,
} from './core/session.js';
import { snapshotFor } from './core/snapshots.js';

/** Holds the one in-memory Session (ADR 0004) and feeds it the time. */
@Injectable()
export class SessionStore {
  /** Seeded once per server, so each run shuffles the Playlist differently. */
  private state: SessionState = initialSession(Math.floor(Math.random() * 2 ** 32));

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  /** Applies a command and returns the effects left to carry out. */
  dispatch(command: SessionCommand): Effect[] {
    const { state, effects } = decide(this.state, command, this.clock.now());
    this.state = state;
    return effects;
  }

  snapshotFor<D extends Display>(display: D, signIn: SignIn): SnapshotFor[D] {
    return snapshotFor(this.state, display, this.clock.now(), signIn);
  }
}
