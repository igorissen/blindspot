import type { RoundSettings, StartPosition } from '@blindspot/shared';
import { describe, expect, it } from 'vitest';
import { roundStartMs } from '../../src/session/core/round-start.js';

const MINUTE = 60_000;

function settings(
  startPosition: StartPosition,
  roundLengthSeconds = 30,
  fixedOffsetSeconds = 30,
): RoundSettings {
  return { roundLengthSeconds, startPosition, fixedOffsetSeconds };
}

describe('roundStartMs', () => {
  it.each<[string, RoundSettings, number, number, number]>([
    // [case, settings, track duration ms, random in [0, 1), expected start ms]
    ['from the start', settings('start'), 3 * MINUTE, 0.5, 0],
    ['at a fixed offset', settings('fixed', 30, 45), 3 * MINUTE, 0.5, 45_000],
    ['at a fixed offset of 0:00', settings('fixed', 30, 0), 3 * MINUTE, 0.5, 0],
    [
      'at a 2:00 fixed offset in a long track',
      settings('fixed', 90, 120),
      4 * MINUTE,
      0.5,
      120_000,
    ],
    ['at random, lowest draw: 20% in', settings('random'), 3 * MINUTE, 0, 36_000],
    ['at random, middle draw: 40% in', settings('random'), 3 * MINUTE, 0.5, 72_000],
    [
      'at random, highest draw: just under 60% in',
      settings('random'),
      3 * MINUTE,
      0.999_999,
      107_999,
    ],
    [
      'a fixed offset pulled back so the Round ends with the track',
      settings('fixed', 30, 120),
      2 * MINUTE,
      0.5,
      90_000,
    ],
    [
      'a random start pulled back so the Round ends with the track',
      settings('random', 90),
      2 * MINUTE,
      0.5,
      30_000,
    ],
    [
      'a fixed offset that ends the Round exactly with the track',
      settings('fixed', 30, 90),
      2 * MINUTE,
      0.5,
      90_000,
    ],
    ['a fixed offset in a track as long as the Round', settings('fixed', 30, 30), 30_000, 0.5, 0],
    ['a fixed offset in a track shorter than the Round', settings('fixed', 30, 30), 20_000, 0.5, 0],
    ['a random start in a track shorter than the Round', settings('random', 60), 45_000, 0.9, 0],
    ['from the start in a track shorter than the Round', settings('start', 90), 10_000, 0.5, 0],
  ])('starts %s', (_, roundSettings, durationMs, random, expected) => {
    expect(roundStartMs(roundSettings, durationMs, random)).toBe(expected);
  });
});
