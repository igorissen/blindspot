import {
  GUESS_FIELDS,
  type BoardPlayerSummary,
  type GuessField,
  type HostSnapshot,
  type NamedGuesses,
  type PlayerDrafts,
  type PlayerGuesses,
  type PlayerJudgements,
  type Phase,
  type RoundTimer,
  type TrackDetails,
  type Display,
  type OwnPlayer,
  type PlayerSummary,
  type PlayerToken,
  type PlaylistPick,
  type RaceMark,
  type RacingPlayer,
  type SignIn,
  type SnapshotFor,
  type Standing,
} from '@blindspot/shared';
import { judge } from './judge.js';
import type { PickedPlaylist, Player, Round, RoundGuess, SessionState } from './session.js';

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
    round: state.round && hostRound(state.phase, state.round, state.players),
  }),
  board: (state, { now, joinUrl }) => ({
    phase: state.phase,
    serverNow: now,
    joinUrl,
    players: boardPlayerSummaries(state.players),
    round: state.round && roundTimer(state.round),
    race: race(state),
    reveal: revealed(state),
    revealedGuesses: revealedGuesses(state, (round, player) => ({
      ...judgedGuesses(round, player),
      color: player.color,
    })),
    standings:
      standings(state)?.map(({ player: { nickname, color }, points, rank }) => ({
        nickname,
        color,
        points,
        rank,
      })) ?? null,
  }),
  play: (state, { now }, playerToken) => ({
    phase: state.phase,
    serverNow: now,
    you: playerToken ? ownPlayer(state.players, playerToken) : null,
    round: state.round && roundTimer(state.round),
    reveal: revealed(state),
    yourGuesses: playerToken ? ownGuesses(state, playerToken) : null,
    yourDrafts: playerToken ? ownDrafts(state, playerToken) : null,
    revealedGuesses: revealedGuesses(state, (round, player) => judgedGuesses(round, player)),
    yourStanding: playerToken ? ownStanding(state, playerToken) : null,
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

/** The Player list the Host Console sees: Nicknames, online dots and points, never tokens. */
function playerSummaries(players: Player[]): PlayerSummary[] {
  return players.map(({ nickname, offlineSince, points }) => ({
    nickname,
    online: offlineSince === null,
    points,
  }));
}

/**
 * Every Player's standing in the Session at the Reveal, most points first and in join order
 * between equals, who share a rank; `null` before it.
 */
function standings({ phase, players }: SessionState): (Standing & { player: Player })[] | null {
  if (phase !== 'reveal') return null;
  const sorted = [...players].sort((a, b) => b.points - a.points);
  return sorted.map((player) => ({
    player,
    points: player.points,
    rank: 1 + sorted.filter((other) => other.points > player.points).length,
  }));
}

/** The Player's own points and rank at the Reveal, or `null` before it or for an unknown token. */
function ownStanding(state: SessionState, token: PlayerToken): Standing | null {
  const own = standings(state)?.find(({ player }) => player.token === token);
  return own ? { points: own.points, rank: own.rank } : null;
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

/** The Round as the Host Console sees it: its countdown and, always, its track and every Guess. */
function hostRound(phase: Phase, round: Round, players: Player[]): HostSnapshot['round'] {
  return {
    ...roundTimer(round),
    track: trackDetails(round),
    guesses: takingPart(round, players).map((player) =>
      phase === 'reveal' ? judgedGuesses(round, player) : namedGuesses(round, player),
    ),
  };
}

/** The Players taking part in `round`, in join order. */
function takingPart(round: Round, players: Player[]): Player[] {
  return players.filter(({ token }) => round.playerTokens.includes(token));
}

/** A Player's Guesses in `round`, not judged yet: only the Reveal judges them (#42). */
function namedGuesses(round: Round, { token, nickname }: Player): NamedGuesses {
  return { nickname, guesses: guessesOf(round, token), judgements: null, score: null };
}

/** A Player's Guesses in `round` as the Reveal shows them, each judged against its track, and their score. */
function judgedGuesses(round: Round, player: Player): NamedGuesses {
  const named = namedGuesses(round, player);
  const judgements: PlayerJudgements = byField((field) =>
    judge(field, named.guesses[field], round.track),
  );
  return { ...named, judgements, score: round.scores?.[player.token] ?? null };
}

/**
 * The submission race the Board shows while a Round is on: each Player's marks, timed from when
 * the Round opened, without any Guess text (ADR 0003); `null` in every other phase.
 */
function race({ phase, round, players }: SessionState): RacingPlayer[] | null {
  if (phase !== 'round' || !round) return null;
  return takingPart(round, players).map(({ token, nickname, color }) => ({
    nickname,
    color,
    marks: byField((field) => raceMark(round, token, field)),
  }));
}

/**
 * When and how the Player behind `token` locked `field`, or `null` while it is open. A Guess is
 * only accepted once the timer runs, so the Round opened `lengthMs` before it ends.
 */
function raceMark(round: Round, token: PlayerToken, field: GuessField): RaceMark | null {
  const made = guessMade(round, token, field);
  if (!made || round.endsAt === null) return null;
  const openedAt = round.endsAt - round.lengthMs;
  return { status: made.guess.status, elapsedMs: made.receivedAt - openedAt };
}

/**
 * A Player's own Guesses in the current Round, the only Guess text their snapshot carries before
 * the Reveal; `null` when they take no part in it.
 */
function ownGuesses({ round }: SessionState, token: PlayerToken): PlayerGuesses | null {
  return round?.playerTokens.includes(token) ? guessesOf(round, token) : null;
}

/**
 * A Player's own Drafts while a Round they take part in is on: only their own snapshot carries
 * them, and only until the Reveal, which auto-submits them.
 */
function ownDrafts({ phase, round }: SessionState, token: PlayerToken): PlayerDrafts | null {
  if (phase !== 'round' || !round?.playerTokens.includes(token)) return null;
  return byField(
    (field) =>
      round.drafts.find((draft) => draft.token === token && draft.field === field)?.text ?? '',
  );
}

/** The Guesses the Player behind `token` made in `round`, one per field. */
function guessesOf(round: Round, token: PlayerToken): PlayerGuesses {
  return byField((field) => guessMade(round, token, field)?.guess ?? null);
}

/** The Guess the Player behind `token` made for `field` in `round`, or `undefined` while it is open. */
function guessMade(round: Round, token: PlayerToken, field: GuessField): RoundGuess | undefined {
  return round.guesses.find((entry) => entry.token === token && entry.field === field);
}

/** `value(field)` for every Guess field, so a field added to `GUESS_FIELDS` is covered too. */
function byField<T>(value: (field: GuessField) => T): Record<GuessField, T> {
  return Object.fromEntries(GUESS_FIELDS.map((field) => [field, value(field)])) as Record<
    GuessField,
    T
  >;
}

/** A Round's countdown, without anything that identifies its track. */
function roundTimer({ number, endsAt }: Round): RoundTimer {
  return { number, roundEndsAt: endsAt };
}

/** The track the Board and Player Controllers may show: only once its Round is revealed. */
function revealed(state: SessionState): TrackDetails | null {
  return state.phase === 'reveal' && state.round ? trackDetails(state.round) : null;
}

/**
 * Every Guess of the Round, projected for the Board or a Player Controller: they may show them
 * only once the Round is revealed, so `null` until then.
 */
function revealedGuesses<T>(
  { phase, round, players }: SessionState,
  project: (round: Round, player: Player) => T,
): T[] | null {
  if (phase !== 'reveal' || !round) return null;
  return takingPart(round, players).map((player) => project(round, player));
}

function trackDetails({ track: { title, artists, coverUrl } }: Round): TrackDetails {
  return { title, artists, coverUrl };
}
