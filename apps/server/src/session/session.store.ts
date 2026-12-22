import type { Command, Display, SnapshotFor } from '@blindspot/shared';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from './clock.js';
import { decide, type Effect, initialSession, type SessionState } from './core/session.js';
import { snapshotFor } from './core/snapshots.js';

/** Holds the one in-memory Session (ADR 0004) and feeds it the time. */
@Injectable()
export class SessionStore {
  private state: SessionState = initialSession();

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  /** Applies a command and returns the effects left to carry out. */
  dispatch(command: Command): Effect[] {
    const { state, effects } = decide(this.state, command, this.clock.now());
    this.state = state;
    return effects;
  }

  snapshotFor<D extends Display>(display: D): SnapshotFor[D] {
    return snapshotFor(this.state, display, this.clock.now());
  }
}
