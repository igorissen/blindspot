import { THEMES } from '@blindspot/shared';
import type { ThemeTrackLists } from '../music-source.js';

/**
 * Each Theme's Spotify tracks, fixed in the code (ADR 0006). The Host's Playlist may
 * hold one too: it then plays as a Round like any other track, which a Theme never counts as.
 */
export const SPOTIFY_THEME_TRACKS: ThemeTrackLists = {
  // Know Me – Moavii, Mood – Sunova.
  lobby: ['3UYFcnk2IfDoD7YA1gU6vq', '5kmBGrOWVeqlbnDOTeev1e'],
  // Cloud – Lukrembo, Blur – Hazelwood, Timelapse – tubebackr.
  reveal: ['5cZHn5iro8TInpLo0UyILQ', '4rzbJ7AsP324TgCv9JgWPV', '6jKPJTiG8uwMjI9A9AoQAd'],
  // Funky – Waesto, Above It All – Moavii.
  results: ['7xihPsJw5S5QLsOOHToVDF', '5M44nE6PgwdYcLwj91WPtY'],
};

/** Whether `trackId` is one of a Theme's tracks, the only ones the Host Console may play as one. */
export function isSpotifyThemeTrack(trackId: string): boolean {
  return THEMES.some((theme) => SPOTIFY_THEME_TRACKS[theme].includes(trackId));
}
