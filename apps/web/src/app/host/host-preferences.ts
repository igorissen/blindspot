import type { RoundSettings } from '@blindspot/shared';

/**
 * What the Host Console remembers in its own `localStorage` (ADR 0004): the
 * last Playlist and Round settings, as Host preferences rather than Session
 * data, so they survive a server restart, the volume, from 0 to 100, and whether the Themes play
 * (the Music toggle).
 */
export interface HostPreferences {
  playlistId?: string;
  settings?: RoundSettings;
  volume?: number;
  music?: boolean;
}

const KEY = 'blindspot.host';

/** The stored preferences, or none if nothing readable is stored. The server checks the settings anyway. */
export function loadHostPreferences(): HostPreferences {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return typeof stored === 'object' && stored !== null ? (stored as HostPreferences) : {};
  } catch {
    return {};
  }
}

export function saveHostPreferences(changes: HostPreferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadHostPreferences(), ...changes }));
  } catch {
    // Storage full or blocked: the Host only loses the prefill.
  }
}
