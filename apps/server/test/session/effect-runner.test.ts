import { describe, expect, it, vi } from 'vitest';
import { EffectRunner } from '../../src/session/effect-runner.js';

describe('the effect runner', () => {
  it('carries out each effect with its handler', () => {
    const broadcast = vi.fn();
    const runner = new EffectRunner({ broadcast }, { error: vi.fn() });

    runner.run([{ type: 'broadcast' }, { type: 'broadcast' }]);

    expect(broadcast).toHaveBeenCalledTimes(2);
  });

  it('logs an effect that throws and still carries out the next one', () => {
    const failure = new Error('socket gone');
    const broadcast = vi.fn().mockImplementationOnce(() => {
      throw failure;
    });
    const error = vi.fn();
    const runner = new EffectRunner({ broadcast }, { error });

    runner.run([{ type: 'broadcast' }, { type: 'broadcast' }]);

    expect(broadcast).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledWith('The broadcast effect failed', failure.stack);
  });
});
