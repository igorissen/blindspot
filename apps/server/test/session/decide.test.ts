import { describe, expect, it } from 'vitest';
import { decide, initialSession } from '../../src/session/core/session.js';

describe('decide', () => {
  it('starts a Session in Setup', () => {
    expect(initialSession().phase).toBe('setup');
  });

  it('moves from Setup to Joining on startSession and broadcasts the change', () => {
    const { state, effects } = decide(initialSession(), { type: 'startSession' }, 1_000);

    expect(state.phase).toBe('joining');
    expect(effects).toEqual([{ type: 'broadcast' }]);
  });

  it('ignores startSession once the Session has started', () => {
    const joining = decide(initialSession(), { type: 'startSession' }, 1_000).state;

    const { state, effects } = decide(joining, { type: 'startSession' }, 2_000);

    expect(state).toEqual(joining);
    expect(effects).toEqual([]);
  });
});
