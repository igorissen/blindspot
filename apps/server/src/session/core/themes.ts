import { type Theme, THEMES, type ThemeTracks } from '@blindspot/shared';
import { draw } from './shuffle.js';

/**
 * Each Theme's Spotify tracks, fixed in the code (ADR 0006): a Session plays one of each, whole and
 * on repeat. None is ever a Playlist's track in a Round.
 */
export const THEME_TRACK_IDS: Readonly<Record<Theme, readonly string[]>> = {
  // Know Me – Moavii, Mood – Sunova.
  lobby: ['3UYFcnk2IfDoD7YA1gU6vq', '5kmBGrOWVeqlbnDOTeev1e'],
  // Cloud – Lukrembo, Blur – Hazelwood, Timelapse – tubebackr.
  reveal: ['5cZHn5iro8TInpLo0UyILQ', '4rzbJ7AsP324TgCv9JgWPV', '6jKPJTiG8uwMjI9A9AoQAd'],
  // Funky – Waesto, Above It All – Moavii.
  results: ['7xihPsJw5S5QLsOOHToVDF', '5M44nE6PgwdYcLwj91WPtY'],
};

/** Whether `trackId` is one of a Theme's tracks, the only ones the Host Console may play as one. */
export function isThemeTrack(trackId: string): boolean {
  return THEMES.some((theme) => THEME_TRACK_IDS[theme].includes(trackId));
}

/**
 * Mixed into the Session's seed for the Theme picks, so they draw apart from the shuffle and the
 * start positions without advancing the seed those read.
 */
const THEME_SEED_MIX = 0x7e3e5a1d;

/** One track per Theme, at random from `seed`: the same seed always picks the same ones. */
export function pickThemeTracks(seed: number): ThemeTracks {
  let next = (seed ^ THEME_SEED_MIX) >>> 0;
  const pick = (theme: Theme): string => {
    const { random, seed: advanced } = draw(next);
    next = advanced;
    const tracks = THEME_TRACK_IDS[theme];
    return tracks[Math.floor(random * tracks.length)];
  };
  return { lobby: pick('lobby'), reveal: pick('reveal'), results: pick('results') };
}
