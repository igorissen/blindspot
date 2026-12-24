import type { Display, PlayerToken, SignIn, SnapshotFor } from '@blindspot/shared';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from './clock.js';
import {
  decide,
  type Decision,
  initialSession,
  isPlayer,
  nicknameHolder,
  type SessionCommand,
  type SessionState,
  wasRejoined,
  wasRemoved,
} from './core/session.js';
import { snapshotFor } from './core/snapshots.js';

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

  snapshotFor<D extends Display>(
    display: D,
    signIn: SignIn,
    playerToken?: PlayerToken,
  ): SnapshotFor[D] {
    const context = { now: this.clock.now(), signIn, joinUrl: this.joinUrl };
    return snapshotFor(this.state, display, context, playerToken);
  }

  /** Whether a Player with this token exists in the Session: a reconnect is accepted only then. */
  hasPlayer(token: PlayerToken): boolean {
    return isPlayer(this.state.players, token);
  }

  /** Whether the Host removed the Player with this token from the Session. */
  wasRemoved(token: PlayerToken): boolean {
    return wasRemoved(this.state, token);
  }

  /** Whether the Player with this token has since rejoined under a new one. */
  wasRejoined(token: PlayerToken): boolean {
    return wasRejoined(this.state, token);
  }

  /** The Nickname, as it appears, of the Player whose Nickname matches `nickname`, if any. */
  nicknameHolder(nickname: string): string | undefined {
    return nicknameHolder(this.state, nickname)?.nickname;
  }
}
