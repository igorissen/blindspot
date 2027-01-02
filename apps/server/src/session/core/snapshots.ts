import {
  GUESS_FIELDS,
  type BoardPlayerCard,
  type GuessField,
  type HostSnapshot,
  type HostTrack,
  type HostStanding,
  type NamedGuesses,
  type PlayerDrafts,
  type PlayerGuesses,
  type RoundCounts,
  type RoundTimer,
  type TrackDetails,
  type UpNext,
  type Display,
  type OwnPlayer,
  type PlayerSummary,
  type PlayerToken,
  type PlaylistPick,
  type RaceMark,
  type RacingPlayer,
  type SignIn,
  type SnapshotFor,
  type OwnRoundScore,
  type OwnStanding,
  type Winner,
} from '@blindspot/shared';
import { finalStandings, type PlayerStanding, sessionPoints, standings } from './score.js';
import {
  type PickedPlaylist,
  type Player,
  type Round,
  type RoundGuess,
  type SessionState,
  isHostCall,
  nextTrack,
  tracksLeft,
  whoRoundWaitsFor,
} from './session.js';
import type { ThemeTrackLists, Track } from '../../music/music-source.js';
import { pickThemeTracks } from './themes.js';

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
  host: (state, { now, signIn, themeTracks }) => ({
    phase: state.phase,
    serverNow: now,
    signIn,
    playlists: state.playlists,
    playlist: state.playlist && hostPlaylist(state.playlist),
    settings: state.settings,
    players: playerSummaries(state),
    round: state.round && hostRound(state, state.round),
    tracksLeft: tracksLeft(state),
    upNext: upNext(state),
    standings: resultsStandings(state)?.map(toStanding) ?? null,
    failedTracks: state.failedTracks.map(trackDetails),
    playbackStopped: state.playbackStopped,
    musicStop: state.musicStop,
    themeTracks: pickThemeTracks(state.themeDraws, themeTracks),
  }),
  board: (state, { now, joinUrl }) => ({
    phase: state.phase,
    serverNow: now,
    joinUrl,
    players: boardPlayerCards(state.players),
    round: state.round && roundTimer(state.round),
    race: race(state),
    counts: roundCounts(state, now),
    reveal: revealed(state),
    revealedGuesses: revealedGuesses(state, (round, player) => ({
      ...judgedGuesses(state, round, player),
      color: player.color,
    })),
    standings:
      revealedStandings(state)?.map((standing) => ({
        ...toStanding(standing),
        color: standing.player.color,
        isNew: !tookPart(state, standing.player.token),
      })) ?? null,
  }),
  play: (state, { now }, playerToken) => ({
    phase: state.phase,
    serverNow: now,
    you: playerToken ? ownPlayer(state, playerToken) : null,
    round: state.round && roundTimer(state.round),
    reveal: revealed(state),
    counts: roundCounts(state, now),
    yourGuesses: playerToken ? ownGuesses(state, playerToken) : null,
    yourDrafts: playerToken ? ownDrafts(state, playerToken) : null,
    revealedGuesses: revealedGuesses(state, (round, player) => judgedGuesses(state, round, player)),
    yourStanding: playerToken ? ownStanding(state, playerToken) : null,
    yourRoundScore: playerToken ? ownRoundScore(state, playerToken) : null,
    tracksLeft: tracksLeft(state),
    winners: winners(state),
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
  /** Each Theme's tracks, as the music source lists them: the Host Console plays the Session's. */
  themeTracks: ThemeTrackLists;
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

/** The Player list the Host Console sees: Nicknames, neon colors, online dots and points, never tokens. */
function playerSummaries({ players, roundScores }: SessionState): PlayerSummary[] {
  return players.map((player) => ({
    nickname: player.nickname,
    color: player.color,
    online: isOnline(player),
    points: sessionPoints(roundScores, player.token),
  }));
}

/**
 * The Standings, which the Board and Player Controllers show only at the Reveal and, final, at the
 * Results; `null` in every other phase.
 */
function revealedStandings(state: SessionState): PlayerStanding[] | null {
  if (state.phase === 'reveal') return standings(state.players, state.roundScores);
  return resultsStandings(state);
}

/** A Standing as a display sees it: the Player's Nickname, never their token. */
function toStanding({ player, points, rank }: PlayerStanding): HostStanding {
  return { nickname: player.nickname, points, rank };
}

/** The final Standings, which every display shows at the Results; `null` before them. */
function resultsStandings({ phase, players, roundScores }: SessionState): PlayerStanding[] | null {
  return phase === 'results' ? finalStandings(players, roundScores) : null;
}

/**
 * The Player's own points and rank at the Reveal, with how many Players are ranked, or `null`
 * before it or for an unknown token.
 */
function ownStanding(state: SessionState, token: PlayerToken): OwnStanding | null {
  const ranked = revealedStandings(state);
  const own = ranked?.find(({ player }) => player.token === token);
  return ranked && own ? { points: own.points, rank: own.rank, playerCount: ranked.length } : null;
}

/**
 * The Players at rank 1 in the final Standings, with their points, at the Results: the Nicknames
 * and points the Board shows too, never tokens. `null` before the Results.
 */
function winners(state: SessionState): Winner[] | null {
  return (
    resultsStandings(state)
      ?.filter(({ rank }) => rank === 1)
      .map(({ player, points }) => ({ nickname: player.nickname, points })) ?? null
  );
}

/**
 * What the Player scored in the revealed Round, field by field, which only their own snapshot
 * carries; `null` before the Reveal, or when they took no part in the Round.
 */
function ownRoundScore(
  { phase, round, roundScores }: SessionState,
  token: PlayerToken,
): OwnRoundScore | null {
  if (phase !== 'reveal' || !round) return null;
  const score = roundScores.find((entry) => entry.round === round.number)?.byPlayer[token];
  return score
    ? { points: score.points, grade: score.grade, fieldPoints: { ...score.fieldPoints } }
    : null;
}

/** Whether the Player behind `token` has taken part in a revealed Round: each scored them, if only 0. */
function tookPart({ roundScores }: SessionState, token: PlayerToken): boolean {
  return roundScores.some(({ byPlayer }) => token in byPlayer);
}

/** The Player list the Board sees: Nicknames, neon colors and whether each is online, never tokens. */
function boardPlayerCards(players: Player[]): BoardPlayerCard[] {
  return players.map((player) => ({
    nickname: player.nickname,
    color: player.color,
    online: isOnline(player),
  }));
}

/** Whether a Player's phone is connected: a display shows them offline otherwise. */
function isOnline({ offlineSince }: Player): boolean {
  return offlineSince === null;
}

/** The Player a Controller belongs to, or `null` when the token is unknown (a stale Session). */
function ownPlayer({ players, roundScores }: SessionState, token: PlayerToken): OwnPlayer | null {
  const player = players.find((candidate) => candidate.token === token);
  if (!player) return null;
  const { nickname, color } = player;
  return { nickname, token, color, points: sessionPoints(roundScores, token) };
}

/** The Round as the Host Console sees it: its countdown and, always, its track and every Guess. */
function hostRound(state: SessionState, round: Round): HostSnapshot['round'] {
  const { players } = state;
  return {
    ...roundTimer(round),
    track: hostTrack(round.track),
    guesses: takingPart(round, players).map((player) => judgedGuesses(state, round, player)),
  };
}

/** The Players taking part in `round`, in join order. */
function takingPart(round: Round, players: Player[]): Player[] {
  return players.filter(({ token }) => round.playerTokens.includes(token));
}

/** A Player's Guesses in `round`, not judged yet: only the Reveal judges them (#42). */
function namedGuesses(round: Round, { token, nickname }: Player): NamedGuesses {
  return {
    nickname,
    guesses: guessesOf(round, token),
    judgements: null,
    score: null,
    hostCalls: byField(() => false),
  };
}

/**
 * A Player's Guesses in `round` with how the Reveal judged them and what they scored: neither
 * before the Reveal, which alone judges and scores them.
 */
function judgedGuesses({ roundScores }: SessionState, round: Round, player: Player): NamedGuesses {
  const score = roundScores.find((entry) => entry.round === round.number)?.byPlayer[player.token];
  return {
    ...namedGuesses(round, player),
    judgements: round.judgements?.[player.token] ?? null,
    // What breaks ties in the Results stays on the server.
    score: score ? { points: score.points, grade: score.grade } : null,
    hostCalls: byField((field) => isHostCall(round, player.token, field)),
  };
}

/**
 * The submission race the Board shows while a Round is on: each Player's marks, timed from when
 * the Round opened, without any Guess text (ADR 0003); `null` in every other phase.
 */
function race({ phase, round, players }: SessionState): RacingPlayer[] | null {
  if (phase !== 'round' || !round) return null;
  return takingPart(round, players).map((player) => ({
    nickname: player.nickname,
    color: player.color,
    online: isOnline(player),
    marks: byField((field) => raceMark(round, player.token, field)),
  }));
}

/**
 * Where the Round stands, as the Board shows it above the countdown, "Round 3 of 6" and "4 of 6
 * are done", and a Player Controller once its Player is locked in, counted by the rule that ends
 * the Round early; `null` outside a Round.
 */
function roundCounts(state: SessionState, now: number): RoundCounts | null {
  const waiting = whoRoundWaitsFor(state, now);
  if (!waiting || !state.round) return null;
  return {
    roundCount: state.round.number + tracksLeft(state),
    waitedFor: waiting.waitedFor.length,
    done: waiting.done.length,
  };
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
  return state.phase === 'reveal' && state.round ? trackDetails(state.round.track) : null;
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

/** The next Round's track, which only the Host Console sees, with the id a Skip names it by. */
function upNext(state: SessionState): UpNext | null {
  const track = nextTrack(state);
  return track && hostTrack(track);
}

/** A track as only the Host Console sees it: with its id. */
function hostTrack(track: Track): HostTrack {
  return { id: track.id, ...trackDetails(track) };
}

function trackDetails({ title, artists, coverUrl }: Track): TrackDetails {
  return { title, artists, coverUrl };
}
