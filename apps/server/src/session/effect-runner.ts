import { stackOf } from '../errors.js';
import type { Effect } from './core/session.js';

/** One adapter per effect type: the effect runner calls it with the effect. */
export type EffectHandlers = {
  [Type in Effect['type']]: (effect: Extract<Effect, { type: Type }>) => void;
};

/** Where failed effects are reported: Nest's `Logger` fits. */
export interface ErrorLog {
  error(message: string, stack?: string): void;
}

/** Carries out the effects `decide` returns. A failing effect is logged and never stops the others. */
export class EffectRunner {
  constructor(
    private readonly handlers: EffectHandlers,
    private readonly log: ErrorLog,
  ) {}

  run(effects: readonly Effect[]): void {
    for (const effect of effects) {
      try {
        // TypeScript can't pair each effect with its own handler through the union, so widen once here.
        (this.handlers[effect.type] as (effect: Effect) => void)(effect);
      } catch (error) {
        this.log.error(`The ${effect.type} effect failed`, stackOf(error));
      }
    }
  }
}
