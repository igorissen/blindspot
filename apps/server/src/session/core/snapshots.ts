import type { Display, PlayerSummary, PlaylistPick, SignIn, SnapshotFor } from '@blindspot/shared';
import type { PickedPlaylist, Player, SessionState } from './session.js';

/**
 * The full snapshot each display may see (ADR 0003). Each role gets its own
 * projection, so a field added to the state reaches the Board or a Player
 * only when it is written here on purpose.
 */
const PROJECTIONS: {
  [D in Display]: (
    state: SessionState,
    now: number,
    signIn: SignIn,
    playerToken: string | undefined,
  ) => SnapshotFor[D];
} = {
  host: (state, now, signIn) => ({
    phase: state.phase,
    serverNow: now,
    signIn,
    playlists: state.playlists,
    playlist: state.playlist && hostPlaylist(state.playlist),
    settings: state.settings,
    players: playerSummaries(state.players),
  }),
  board: (state, now) => ({
    phase: state.phase,
    serverNow: now,
    players: playerSummaries(state.players),
  }),
  play: (state, now, _signIn, playerToken) => ({
    phase: state.phase,
    serverNow: now,
    you: playerToken ? ownPlayer(state.players, playerToken) : null,
  }),
};

/** `signIn` comes from the music source, like `now` from the clock: the core passes it to the Host untouched. */
export function snapshotFor<D extends Display>(
  state: SessionState,
  display: D,
  now: number,
  signIn: SignIn,
  playerToken?: string,
): SnapshotFor[D] {
  return PROJECTIONS[display](state, now, signIn, playerToken);
}

/** The Host sees how many tracks loaded, never the tracks themselves before a Round. */
function hostPlaylist(playlist: PickedPlaylist): PlaylistPick {
  if (playlist.status !== 'loaded') return playlist;
  const { id, name, tracks, skippedCount } = playlist;
  return { status: 'loaded', id, name, loadedCount: tracks.length, skippedCount };
}

/** The Player list the Host Console and the Board see: nicknames and online dots, never tokens. */
function playerSummaries(players: Player[]): PlayerSummary[] {
  return players.map(({ nickname, online }) => ({ nickname, online }));
}

/** The Player a Controller belongs to, or `null` when the token is unknown (a stale Session). */
function ownPlayer(players: Player[], token: string): { nickname: string; token: string } | null {
  const player = players.find((candidate) => candidate.token === token);
  return player ? { nickname: player.nickname, token: player.token } : null;
}
