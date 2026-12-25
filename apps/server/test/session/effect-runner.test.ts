import { describe, expect, it, vi } from 'vitest';
import { EffectRunner, type EffectHandlers } from '../../src/session/effect-runner.js';

/** Handlers that do nothing, except those a test passes in. */
function handlers(overrides: Partial<EffectHandlers>): EffectHandlers {
  return {
    broadcast: vi.fn(),
    pushToPlayer: vi.fn(),
    revokePlayerTokens: vi.fn(),
    revokePlayerToken: vi.fn(),
    listPlaylists: vi.fn(),
    loadPlaylist: vi.fn(),
    playTrack: vi.fn(),
    pauseAudio: vi.fn(),
    reconnectMusicSource: vi.fn(),
    scheduleTimeout: vi.fn(),
    schedulePlaybackTimeout: vi.fn(),
    scheduleDisconnectGrace: vi.fn(),
    ...overrides,
  };
}

describe('the effect runner', () => {
  it('carries out each effect with its handler', () => {
    const broadcast = vi.fn();
    const runner = new EffectRunner(handlers({ broadcast }), { error: vi.fn() });

    runner.run([{ type: 'broadcast' }, { type: 'broadcast' }]);

    expect(broadcast).toHaveBeenCalledTimes(2);
  });

  it('logs an effect that throws and still carries out the next one', () => {
    const failure = new Error('socket gone');
    const broadcast = vi.fn().mockImplementationOnce(() => {
      throw failure;
    });
    const error = vi.fn();
    const runner = new EffectRunner(handlers({ broadcast }), { error });

    runner.run([{ type: 'broadcast' }, { type: 'broadcast' }]);

    expect(broadcast).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledWith('The broadcast effect failed', failure.stack);
  });
});
