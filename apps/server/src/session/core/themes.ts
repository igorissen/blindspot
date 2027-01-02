import { type Theme, THEMES, type ThemeTracks } from '@blindspot/shared';
import type { ThemeTrackLists } from '../../music/music-source.js';
import { draw } from './shuffle.js';

/**
 * One random draw per Theme, in [0, 1), made when the Session is created: it picks the Theme's
 * track from whatever the music source lists (ADR 0006), so the core knows no track of its own.
 */
export type ThemeDraws = Record<Theme, number>;

/**
 * Mixed into the Session's seed for the Theme draws, so they draw apart from the shuffle and the
 * start positions without advancing the seed those read.
 */
const THEME_SEED_MIX = 0x7e3e5a1d;

/** One draw per Theme from `seed`: the same seed always draws the same. */
export function drawThemes(seed: number): ThemeDraws {
  let next = (seed ^ THEME_SEED_MIX) >>> 0;
  const draws = {} as ThemeDraws;
  for (const theme of THEMES) {
    const { random, seed: advanced } = draw(next);
    next = advanced;
    draws[theme] = random;
  }
  return draws;
}

/** The track each Theme plays in the Session: its draw, over the music source's list. */
export function pickThemeTracks(draws: ThemeDraws, lists: ThemeTrackLists): ThemeTracks {
  const pick = (theme: Theme) => lists[theme][Math.floor(draws[theme] * lists[theme].length)];
  return { lobby: pick('lobby'), reveal: pick('reveal'), results: pick('results') };
}
