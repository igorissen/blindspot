import type { Display, PlaylistPick, SnapshotFor } from '@blindspot/shared';
import type { PickedPlaylist, SessionState } from './session.js';

/**
 * The full snapshot each display may see (ADR 0003). Each role gets its own
 * projection, so a field added to the state reaches the Board or a Player
 * only when it is written here on purpose.
 */
const PROJECTIONS: { [D in Display]: (state: SessionState, now: number) => SnapshotFor[D] } = {
  host: (state, now) => ({
    phase: state.phase,
    serverNow: now,
    playlists: state.playlists,
    playlist: state.playlist && hostPlaylist(state.playlist),
    settings: state.settings,
  }),
  board: (state, now) => ({ phase: state.phase, serverNow: now }),
  play: (state, now) => ({ phase: state.phase, serverNow: now }),
};

export function snapshotFor<D extends Display>(
  state: SessionState,
  display: D,
  now: number,
): SnapshotFor[D] {
  return PROJECTIONS[display](state, now);
}

/** The Host sees how many tracks loaded, never the tracks themselves before a Round. */
function hostPlaylist(playlist: PickedPlaylist): PlaylistPick {
  if (playlist.status !== 'loaded') return playlist;
  const { id, name, tracks, skippedCount } = playlist;
  return { status: 'loaded', id, name, loadedCount: tracks.length, skippedCount };
}
