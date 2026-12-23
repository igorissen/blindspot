import type {
  BoardPlayerSummary,
  HostSnapshot,
  RoundTimer,
  TrackDetails,
  Display,
  OwnPlayer,
  PlayerSummary,
  PlayerToken,
  PlaylistPick,
  SignIn,
  SnapshotFor,
} from '@blindspot/shared';
import type { PickedPlaylist, Player, Round, SessionState } from './session.js';

/**
 * The full snapshot each display may see (ADR 0003). Each role gets its own
 * projection, so a field added to the state reaches the Board or a Player
 * only when it is written here on purpose.
 */
const PROJECTIONS: {
  [D in Display]: (
    state: SessionState,
    context: SnapshotContext,
    playerToken: PlayerToken | undefined,
  ) => SnapshotFor[D];
} = {
  host: (state, { now, signIn }) => ({
    phase: state.phase,
    serverNow: now,
    signIn,
    playlists: state.playlists,
    playlist: state.playlist && hostPlaylist(state.playlist),
    settings: state.settings,
    players: playerSummaries(state.players),
    round: state.round && hostRound(state.round),
  }),
  board: (state, { now, joinUrl }) => ({
    phase: state.phase,
    serverNow: now,
    joinUrl,
    players: boardPlayerSummaries(state.players),
    round: state.round && roundTimer(state.round),
    reveal: revealed(state),
  }),
  play: (state, { now }, playerToken) => ({
    phase: state.phase,
    serverNow: now,
    you: playerToken ? ownPlayer(state.players, playerToken) : null,
    round: state.round && roundTimer(state.round),
    reveal: revealed(state),
  }),
};

/**
 * What a snapshot needs from outside the Session state. The adapters supply it
 * and the core passes it on untouched: `now` from the clock, `signIn` from the
 * music source, and `joinUrl` from the server's config.
 */
export interface SnapshotContext {
  now: number;
  signIn: SignIn;
  /** The Join URL, which the Board shows as a QR code. */
  joinUrl: string;
}

export function snapshotFor<D extends Display>(
  state: SessionState,
  display: D,
  context: SnapshotContext,
  playerToken?: PlayerToken,
): SnapshotFor[D] {
  return PROJECTIONS[display](state, context, playerToken);
}

/** The Host sees how many tracks loaded, never the tracks themselves before a Round. */
function hostPlaylist(playlist: PickedPlaylist): PlaylistPick {
  if (playlist.status !== 'loaded') return playlist;
  const { id, name, tracks, skippedCount } = playlist;
  return { status: 'loaded', id, name, loadedCount: tracks.length, skippedCount };
}

/** The Player list the Host Console sees: Nicknames and online dots, never tokens. */
function playerSummaries(players: Player[]): PlayerSummary[] {
  return players.map(({ nickname, online }) => ({ nickname, online }));
}

/** The Player list the Board sees: Nicknames and neon colors, never tokens. */
function boardPlayerSummaries(players: Player[]): BoardPlayerSummary[] {
  return players.map(({ nickname, color }) => ({ nickname, color }));
}

/** The Player a Controller belongs to, or `null` when the token is unknown (a stale Session). */
function ownPlayer(players: Player[], token: PlayerToken): OwnPlayer | null {
  const player = players.find((candidate) => candidate.token === token);
  return player ? { nickname: player.nickname, token: player.token } : null;
}

/** The Round as the Host Console sees it: its countdown and, always, its track. */
function hostRound(round: Round): HostSnapshot['round'] {
  return { ...roundTimer(round), track: trackDetails(round) };
}

/** A Round's countdown, without anything that identifies its track. */
function roundTimer({ number, endsAt }: Round): RoundTimer {
  return { number, roundEndsAt: endsAt };
}

/** The track the Board and Player Controllers may show: only once its Round is revealed. */
function revealed(state: SessionState): TrackDetails | null {
  return state.phase === 'reveal' && state.round ? trackDetails(state.round) : null;
}

function trackDetails({ track: { title, artists, coverUrl } }: Round): TrackDetails {
  return { title, artists, coverUrl };
}
