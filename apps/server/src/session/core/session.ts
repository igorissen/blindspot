import type { Command, Phase } from '@blindspot/shared';

/**
 * The Session core (ADR 0003): plain TypeScript with no clock, timers or I/O.
 * Time arrives as `now`, and adapters carry out the effects it returns.
 */

export interface SessionState {
  phase: Phase;
}

/** Push a fresh snapshot to every connected display. */
export type Effect = { type: 'broadcast' };

export interface Decision {
  state: SessionState;
  effects: Effect[];
}

export function initialSession(): SessionState {
  return { phase: 'setup' };
}

export function decide(state: SessionState, command: Command, now: number): Decision {
  void now; // No rule needs the time yet: Round timing will.
  switch (command.type) {
    case 'startSession':
      if (state.phase !== 'setup') return { state, effects: [] };
      return { state: { ...state, phase: 'joining' }, effects: [{ type: 'broadcast' }] };
  }
}
