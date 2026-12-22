import { RANDOM_START_FRACTION, type RoundSettings } from '@blindspot/shared';

/**
 * Where a Round starts in its track, in milliseconds. The chosen start is
 * pulled back so the track always outlasts the Round:
 * `start = min(chosen, max(0, duration − Round length))`.
 *
 * `random` is a draw in [0, 1) the caller supplies, so this stays pure; only
 * a `random` start position uses it.
 */
export function roundStartMs(settings: RoundSettings, durationMs: number, random: number): number {
  const latestMs = Math.max(0, durationMs - settings.roundLengthSeconds * 1_000);
  return Math.min(chosenStartMs(settings, durationMs, random), latestMs);
}

function chosenStartMs(settings: RoundSettings, durationMs: number, random: number): number {
  switch (settings.startPosition) {
    case 'start':
      return 0;
    case 'fixed':
      return settings.fixedOffsetSeconds * 1_000;
    case 'random': {
      const { min, max } = RANDOM_START_FRACTION;
      return Math.floor(durationMs * (min + random * (max - min)));
    }
  }
}
