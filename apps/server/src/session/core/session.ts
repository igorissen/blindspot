import {
  type Command,
  DEFAULT_ROUND_SETTINGS,
  type Guess,
  type DraftCommand,
  type GuessCommand,
  type GuessField,
  GUESS_FIELDS,
  type MusicStop,
  isAfterRound,
  NICKNAME_LIMITS,
  normalize,
  type Phase,
  PLAYER_COLORS,
  type PlayerColor,
  type PlayerToken,
  type PlaylistList,
  type PlaylistPick,
  type PlayerJudgements,
  type PlaylistSummary,
  type OwnRoundScore,
  type RoundSettings,
  type ThemeTracks,
} from '@blindspot/shared';
import type { LoadedPlaylist, Track } from '../../music/music-source.js';
import { judgeRound } from './judge.js';
import { roundStartMs } from './round-start.js';
import { scoreRound } from './score.js';
import { draw, shuffle } from './shuffle.js';
import { pickThemeTracks } from './themes.js';

/**
 * The Session core (ADR 0003): plain TypeScript with no clock, timers or I/O.
 * Time arrives as `now`, and adapters carry out the effects it returns.
 */

/** A Player who joined the Session. The token is secret: only its owner's Controller receives it. */
export interface Player {
  token: PlayerToken;
  nickname: string;
  /** The Nickname after Guess normalization, to find a duplicate. */
  normalizedNickname: string;
  /** The Player's neon color on the Board: the first color in the palette no other Player holds. */
  color: PlayerColor;
  /**
   * When the Player went offline, or `null` while a Player Controller holds the token open. A Round
   * still waits for them a little after they go offline.
   */
  offlineSince: number | null;
}

/**
 * How long a Round still waits for a Player after their Controller disconnects: a locked phone or a
 * Wi-Fi blip must not end the Round for everyone at once.
 */
export const DISCONNECT_GRACE_MS = 10_000;

/** How long a Round's track has to start playing on the Host Console before it is skipped. */
export const PLAYBACK_TIMEOUT_MS = 5_000;

/**
 * How many tracks may fail to play in a row before play stops between Rounds: each failed track is
 * skipped before its Round opens, and the next one is tried.
 */
export const PLAYBACK_FAILURE_LIMIT = 3;

export interface SessionState {
  phase: Phase;
  playlists: PlaylistList | null;
  /** The Playlist the Host picked in Setup, `null` until they pick one. */
  playlist: PickedPlaylist | null;
  /** The Session's tracks, snapshotted and shuffled from the Playlist at *Start Session*; empty in Setup. */
  tracks: Track[];
  /**
   * Where the next Round's track is in `tracks`: every track before it has played in a Round or
   * been skipped, so the Session holds at most one Round per track.
   */
  nextTrackIndex: number;
  /** Read when each Round starts, so a change applies from the next Round. */
  settings: RoundSettings;
  /** Feeds the shuffle, so the core needs no randomness of its own. */
  seed: number;
  /** The Players who joined, in join order. */
  players: Player[];
  /**
   * The tokens this Session revoked, each with why, so a Player Controller that was offline then is
   * told when it comes back with one.
   */
  revokedTokens: Record<PlayerToken, Revocation>;
  /** The Round playing or last revealed, `null` before the first Round. */
  round: Round | null;
  /**
   * The tracks that failed to play in a row since a track last played, oldest first: each was
   * skipped before its Round opened, and the Host Console says so. A Round started after play
   * stopped, or Back to Setup, counts them afresh.
   */
  failedTracks: Track[];
  /**
   * Whether play stopped between Rounds because `PLAYBACK_FAILURE_LIMIT` tracks failed in a row:
   * until the Host starts a Round again, or goes back to Setup.
   */
  playbackStopped: boolean;
  /**
   * Why the music stopped working, as the music source reported, or `null` while it works: no Round
   * starts until a reconnect works, and a Round already on runs on to its timer, never voided for it.
   */
  musicStop: MusicStop | null;
  /**
   * How many times the music has stopped: a reconnect answers the stop it was asked for, so one that
   * settles after the music stopped again changes nothing.
   */
  musicStopCount: number;
  /**
   * Where the Session was when the Host started the Round whose track has not played yet, to go
   * back to if its tracks keep failing; `null` once a track plays.
   */
  startedFrom: StartedFrom | null;
  /**
   * What each Player scored in every revealed Round, oldest first: a Player's points in the Session
   * add them up, so rescoring a Round only replaces its entry.
   */
  roundScores: RoundScores[];
  /**
   * The Spotify track each Theme plays, picked at random when the Session was created: the Host
   * Console plays them between Rounds, and the core never plays one (ADR 0006).
   */
  themeTracks: ThemeTracks;
}

/** A phase in which the Session waits for the Host's next Round. */
export type BetweenRoundsPhase = Extract<Phase, 'joining' | 'reveal' | 'voided'>;

/** The phase, and the Round shown in it, that the Host started a Round from. */
export interface StartedFrom {
  phase: BetweenRoundsPhase;
  round: Round | null;
}

/**
 * Why a Player token was revoked: the Host removed its Player, or its Player rejoined under a new
 * token from another Player Controller.
 */
export type Revocation = 'removed' | 'rejoined';

/** What each Player taking part scored in one revealed Round, by token. */
export interface RoundScores {
  /** The Round's number: 1 for the first Round of the Session. */
  round: number;
  byPlayer: Record<PlayerToken, PlayerRoundScore>;
}

/** What a Player scored in one Round, with what breaks ties in the Results: never in a snapshot. */
export interface PlayerRoundScore extends OwnRoundScore {
  /**
   * How long the Player took over their right Guesses in the Round, each from when it opened; an
   * auto-submitted one counts as the full Round length.
   */
  rightGuessTotalMs: number;
}

/** One Round: its track, and the timing it was started with. */
export interface Round {
  /** 1 for the first Round of the Session. */
  number: number;
  track: Track;
  /** Where in the track it plays from, in milliseconds. */
  startMs: number;
  /**
   * Read from the settings when the Round starts, so a change applies from the next Round; cut to
   * what is left of the track from `startMs`, since a Round also ends when its track ends.
   */
  lengthMs: number;
  /** When the Round times out: `null` until the Host Console reports its track playing. */
  endsAt: number | null;
  /** The Players taking part, as of its start: one who joins during it plays from the next Round. */
  playerTokens: PlayerToken[];
  /** Every Guess made in this Round, oldest first: at most one per Player and field. */
  guesses: RoundGuess[];
  /** The last draft of each field a Player has typed in, auto-submitted at the Round's end if still open. */
  drafts: RoundDraft[];
  /** How each Player taking part's Guesses are judged, by token: `null` until the Reveal judges them. */
  judgements: Record<PlayerToken, PlayerJudgements> | null;
  /** The Guesses the Host overruled at the Reveal, whose Judgement is flipped: tagged "Host call". */
  hostCalls: HostCall[];
}

/** A Guess the Host overruled: the field of the Player behind `token`. */
export interface HostCall {
  token: PlayerToken;
  field: GuessField;
}

/**
 * A Guess a Player made in a Round, for one field, timed when the server received it. One
 * auto-submitted from the Player's last draft is timed at the Round's end.
 */
export interface RoundGuess {
  token: PlayerToken;
  field: GuessField;
  guess: Guess;
  receivedAt: number;
  /** Whether it was submitted from the Player's last draft at the Round's end, not sent by them. */
  autoSubmitted: boolean;
}

/** What a Player has typed in one field of a Round and not sent yet: never empty. */
export interface RoundDraft {
  token: PlayerToken;
  field: GuessField;
  text: string;
}

/** The core's view of the picked Playlist: once loaded, it keeps the tracks a Round can play. */
export type PickedPlaylist =
  | Exclude<PlaylistPick, { status: 'loaded' }>
  | { status: 'loaded'; id: string; name: string; tracks: Track[]; skippedCount: number };

/**
 * What the adapters report back once an effect has finished: never sent by a display.
 * A load reports the `reference` it was asked for, which a pasted link makes differ from the loaded Playlist's id.
 */
export type AdapterCommand =
  | { type: 'playlistsListed'; playlists: PlaylistSummary[] }
  | { type: 'playlistsListFailed'; error: string }
  | { type: 'playlistLoaded'; reference: string; playlist: LoadedPlaylist }
  | { type: 'playlistLoadFailed'; reference: string; error: string }
  | { type: 'playerConnected'; token: PlayerToken }
  | { type: 'playerDisconnected'; token: PlayerToken }
  /** The grace period a `scheduleDisconnectGrace` effect asked for, for `token`. */
  | { type: 'disconnectGraceEnded'; token: PlayerToken }
  /** The timeout a `scheduleTimeout` effect asked for, for `round`. */
  | { type: 'roundTimedOut'; round: number }
  /** The music source failed to play `trackId`, the track a `playTrack` effect asked for in `round`. */
  | { type: 'trackFailed'; round: number; trackId: string }
  /** The timeout a `schedulePlaybackTimeout` effect asked for, for `trackId` in `round`. */
  | { type: 'playbackTimedOut'; round: number; trackId: string }
  /**
   * The music source stopped working: not one track, but every track from now on. The Host Console
   * sends the same command when its own audio stops.
   */
  | Extract<Command, { type: 'musicStopped' }>
  /** The music source works again, after the `reconnectMusicSource` effect for `stop`. */
  | { type: 'musicReconnected'; stop: number }
  /** The music source still fails, after the `reconnectMusicSource` effect for `stop`. */
  | { type: 'musicReconnectFailed'; stop: number; reason: string };

/**
 * A command the core decides on. `joinSession` and `rejoinSession` carry the token the gateway
 * generated for the Player's connected Controller: the core stays pure and never invents a token
 * itself.
 */
export type SessionCommand =
  | Exclude<Command, { type: PlayerCommand['type'] }>
  | WithToken<JoinCommand>
  | WithToken<GuessCommand>
  | WithToken<DraftCommand>
  | AdapterCommand;

/** A Player Controller's join, or rejoin as an offline Player, for which the gateway issues a token. */
export type JoinCommand = Extract<Command, { type: 'joinSession' | 'rejoinSession' }>;

/** The commands a Player Controller sends: the gateway adds the token its socket holds. */
type PlayerCommand = JoinCommand | GuessCommand | DraftCommand;

type WithToken<C> = C & { token: PlayerToken };

/**
 * Why a join or rejoin was refused, for the gateway to word into a message: the Session is not open
 * yet or has ended, it is full, or the Nickname is taken or invalid. A join with the Nickname of a
 * Player offline for `DISCONNECT_GRACE_MS` or more is `rejoinable`: the Player Controller offers
 * *Rejoin as …?* instead.
 */
export type JoinRefusal = 'setup' | 'ended' | 'full' | 'taken' | 'rejoinable' | 'invalid';

/**
 * Why a Guess was refused: guessing is closed (before the track plays, or after the Round),
 * the token is no Player's, the Player joined during the Round, or the field is already locked.
 */
export type GuessRefusal = 'guessingClosed' | 'notJoined' | 'notInRound' | 'locked';

/**
 * Why a command was refused, for the gateway to word into a message: a join, a Guess, a first Round
 * with no Player, a Round once every track has played or been skipped, or while the music is stopped.
 */
export type Refusal = JoinRefusal | GuessRefusal | 'noPlayers' | 'noTracksLeft' | 'musicStopped';

export type Effect =
  /** Push a fresh snapshot to every connected display. */
  | { type: 'broadcast' }
  /** Push a fresh snapshot only to the Player Controllers holding `token`: the change shows on no other display. */
  | { type: 'pushToPlayer'; token: PlayerToken }
  /** Ask the music source for the Playlists, then report back with `playlistsListed` or `playlistsListFailed`. */
  | { type: 'listPlaylists' }
  /**
   * Load one Playlist from the music source by `reference`, a listed Playlist's id or a pasted link,
   * then report back with `playlistLoaded` or `playlistLoadFailed`.
   */
  | { type: 'loadPlaylist'; reference: string }
  /**
   * Play a track of `round` on the Host Console from `offsetMs` into it, then report back with
   * `trackFailed` if the music source fails to.
   */
  | { type: 'playTrack'; round: number; trackId: string; offsetMs: number }
  /** Pause the music on the Host Console (ADR 0002). */
  | { type: 'pauseAudio' }
  /**
   * Try the music source again after its `stop`th stop, then report back with `musicReconnected`
   * once it works, or `musicReconnectFailed` if it still fails.
   */
  | { type: 'reconnectMusicSource'; stop: number }
  /**
   * Report back with `playbackTimedOut` for `trackId` in `round` once `delayMs` has passed: the
   * Host Console should have reported it playing by then.
   */
  | { type: 'schedulePlaybackTimeout'; round: number; trackId: string; delayMs: number }
  /** Report back with `roundTimedOut` for `round` once `delayMs` has passed. */
  | { type: 'scheduleTimeout'; round: number; delayMs: number }
  /**
   * Forget which Player Controller holds which token: a new Session knows none of them, so each
   * Controller connected under one has no Player until it joins again.
   */
  | { type: 'revokePlayerTokens' }
  /**
   * Forget the Player Controllers holding `token`, and tell them their Player was removed: each
   * stays connected with no Player, free to join again.
   */
  | { type: 'revokePlayerToken'; token: PlayerToken }
  /** Report back with `disconnectGraceEnded` for `token` once `delayMs` has passed. */
  | { type: 'scheduleDisconnectGrace'; token: PlayerToken; delayMs: number };

export interface Decision {
  state: SessionState;
  effects: Effect[];
  /** Why the command was refused, for the gateway to answer its display with. Absent otherwise. */
  refusal?: Refusal;
  /** With a `rejoinable` refusal: the Nickname of the Player to rejoin as, as it appears. */
  rejoinAs?: string;
}

/**
 * A Session in Setup, with its Theme tracks picked. The adapter picks `seed` at random; a test
 * fixes it.
 */
export function initialSession(seed: number): SessionState {
  return {
    phase: 'setup',
    playlists: null,
    playlist: null,
    tracks: [],
    nextTrackIndex: 0,
    settings: DEFAULT_ROUND_SETTINGS,
    seed,
    players: [],
    revokedTokens: {},
    round: null,
    failedTracks: [],
    playbackStopped: false,
    musicStop: null,
    musicStopCount: 0,
    startedFrom: null,
    roundScores: [],
    themeTracks: pickThemeTracks(seed),
  };
}

const BROADCAST: Effect = { type: 'broadcast' };

export function decide(state: SessionState, command: SessionCommand, now: number): Decision {
  switch (command.type) {
    case 'listPlaylists':
      return {
        state: { ...state, playlists: { status: 'loading' } },
        effects: [{ type: 'listPlaylists' }, BROADCAST],
      };
    case 'playlistsListed':
      return {
        state: { ...state, playlists: { status: 'listed', playlists: command.playlists } },
        effects: [BROADCAST],
      };
    case 'playlistsListFailed':
      return {
        state: { ...state, playlists: { status: 'failed', error: command.error } },
        effects: [BROADCAST],
      };
    case 'startSession': {
      const { phase, playlist } = state;
      if (phase !== 'setup' || playlist?.status !== 'loaded' || playlist.tracks.length === 0) {
        return { state, effects: [] };
      }
      const { items: tracks, seed } = shuffle(playlist.tracks, state.seed);
      return {
        state: { ...state, phase: 'joining', tracks, nextTrackIndex: 0, seed },
        effects: [BROADCAST],
      };
    }
    case 'pickPlaylist':
      return pickPlaylist(state, command.playlistId);
    case 'pickPlaylistLink':
      return pickPlaylist(state, command.link);
    case 'playlistLoaded': {
      if (!isLoading(state, command.reference)) return { state, effects: [] };
      const { id, name, items } = command.playlist;
      const tracks = items.flatMap((item) =>
        item.kind === 'track' && item.playable ? [item.track] : [],
      );
      const skippedCount = items.length - tracks.length;
      return {
        state: { ...state, playlist: { status: 'loaded', id, name, tracks, skippedCount } },
        effects: [BROADCAST],
      };
    }
    case 'playlistLoadFailed': {
      const { reference: id, error } = command;
      if (!isLoading(state, id)) return { state, effects: [] };
      return {
        state: { ...state, playlist: { status: 'failed', id, error } },
        effects: [BROADCAST],
      };
    }
    case 'backToSetup':
      // Joining is the only phase before the first Round, so it is the only way back.
      // Joined Players stay; only new joins are refused while in Setup.
      if (state.phase !== 'joining') return { state, effects: [] };
      return {
        state: {
          ...state,
          phase: 'setup',
          tracks: [],
          nextTrackIndex: 0,
          failedTracks: [],
          playbackStopped: false,
        },
        effects: [BROADCAST],
      };
    case 'setRoundSettings':
      // Allowed in every phase: the settings apply from the next Round.
      return { state: { ...state, settings: command.settings }, effects: [BROADCAST] };
    case 'startRound':
      return startRound(state);
    case 'skipTrack':
      return skipTrack(state, command.trackId);
    case 'trackPlaying':
      return startTimer(state, command.round, command.trackId, now);
    case 'resumeMusic':
      return resumeMusic(state, command.round, now);
    case 'trackFailed':
    case 'playbackTimedOut':
      return skipFailedTrack(state, command.round, command.trackId);
    case 'musicStopped':
      return musicStopped(state, command.reason);
    case 'reconnectMusic':
      return reconnectMusic(state);
    case 'musicReconnected':
      return musicReconnected(state, command.stop, now);
    case 'musicReconnectFailed':
      return musicReconnectFailed(state, command.stop, command.reason);
    case 'roundTimedOut':
      return isTimingOut(state, command.round) ? endRound(state, now) : { state, effects: [] };
    case 'endRound':
      return endRound(state, now);
    case 'voidRound':
      return voidRound(state);
    case 'endSession':
      return endSession(state, now);
    case 'showResults':
      return showResults(state);
    case 'newSession':
      return newSession(state);
    case 'overruleGuess':
      return overruleGuess(state, command.round, command.nickname, command.field);
    case 'joinSession':
      return join(state, command.nickname, command.token, now);
    case 'rejoinSession':
      return rejoin(state, command.nickname, command.token, now);
    case 'removePlayer':
      return removePlayer(state, command.nickname, now);
    case 'playerConnected':
      return setOnline(state, command.token, true, now);
    case 'playerDisconnected':
      return setOnline(state, command.token, false, now);
    case 'disconnectGraceEnded':
      return graceEnded(state, command.token, now);
    case 'sendGuess':
      return guess(
        state,
        command.token,
        command.field,
        { status: 'sent', text: command.text },
        now,
      );
    case 'passGuess':
      return guess(state, command.token, command.field, { status: 'passed' }, now);
    case 'draftGuess':
      return draft(state, command.token, command.field, command.text, now);
  }
}

/**
 * Starts the first Round from Joining, or the next one from a Reveal or a voided Round: its track,
 * the next in the shuffled Playlist, plays from the clamped start position with fresh, unlocked
 * fields. A voided Round doesn't count, so the next one takes its number. The Round opens once its
 * track plays; until then, a track that fails to play gives its place to the next (see
 * `skipFailedTrack`).
 */
function startRound(state: SessionState): Decision {
  const { phase } = state;
  if (!isBetweenRoundsPhase(phase)) return { state, effects: [] };
  if (state.players.length === 0) return refuse(state, 'noPlayers');
  if (tracksLeft(state) === 0) return refuse(state, 'noTracksLeft');
  if (state.musicStop) return refuse(state, 'musicStopped');
  const lastNumber = state.round?.number ?? 0;
  const number = phase === 'voided' ? lastNumber : lastNumber + 1;
  const { cued, track, startMs, lengthMs } = cueNextTrack(state);
  return {
    state: {
      ...cued,
      phase: 'round',
      // Failures count in a row until a track plays, except after play stopped on them.
      failedTracks: state.playbackStopped ? [] : state.failedTracks,
      playbackStopped: false,
      startedFrom: { phase, round: state.round },
      round: {
        number,
        track,
        startMs,
        lengthMs,
        endsAt: null,
        playerTokens: state.players.map(({ token }) => token),
        guesses: [],
        drafts: [],
        judgements: null,
        hostCalls: [],
      },
    },
    effects: [...playEffects(number, track, startMs), BROADCAST],
  };
}

/**
 * Takes the next track of the shuffled Playlist for a Round, with where it plays from: the clamped
 * start position, drawn from the seed, and how long it plays.
 */
function cueNextTrack(state: SessionState): {
  cued: SessionState;
  track: Track;
  startMs: number;
  lengthMs: number;
} {
  const track = state.tracks[state.nextTrackIndex];
  const { random, seed } = draw(state.seed);
  const startMs = roundStartMs(state.settings, track.durationMs, random);
  // A track shorter than the Round ends it early, the same as a timeout.
  const lengthMs = Math.min(state.settings.roundLengthSeconds * 1_000, track.durationMs - startMs);
  const cued = { ...state, seed, nextTrackIndex: state.nextTrackIndex + 1 };
  return { cued, track, startMs, lengthMs };
}

/** Plays `track` for Round `number`, skipping it if it isn't playing on the Host Console in time. */
function playEffects(number: number, track: Track, startMs: number): Effect[] {
  return [
    { type: 'playTrack', round: number, trackId: track.id, offsetMs: startMs },
    {
      type: 'schedulePlaybackTimeout',
      round: number,
      trackId: track.id,
      delayMs: PLAYBACK_TIMEOUT_MS,
    },
  ];
}

/**
 * Skips the track of the Round still starting when it fails to play, before the Round opens: the
 * next track takes its place in the same Round, from its own start position, so no display but the
 * Host Console sees it. After `PLAYBACK_FAILURE_LIMIT` failures in a row, or with no track left to
 * try, play stops between Rounds instead: the Session goes back to where the Host started the Round,
 * without the tracks that failed. A report for a track the Round no longer plays, or once it plays,
 * changes nothing; nor does one while the music is stopped, when every track would fail: the Round
 * waits for a reconnect to play its track again.
 */
function skipFailedTrack(state: SessionState, number: number, trackId: string): Decision {
  const { phase, round } = state;
  if (phase !== 'round' || round?.number !== number || round.endsAt !== null) {
    return { state, effects: [] };
  }
  if (state.musicStop) {
    return { state, effects: [] };
  }
  if (round.track.id !== trackId) return { state, effects: [] };
  const failedTracks = [...state.failedTracks, round.track];
  const playbackStopped = failedTracks.length >= PLAYBACK_FAILURE_LIMIT;
  if (playbackStopped || tracksLeft(state) === 0) {
    return stopPlay({ ...state, failedTracks, playbackStopped });
  }
  const { cued, track, startMs, lengthMs } = cueNextTrack(state);
  return {
    state: { ...cued, failedTracks, round: { ...round, track, startMs, lengthMs } },
    effects: [...playEffects(number, track, startMs), BROADCAST],
  };
}

/**
 * Drops the track up next between Rounds without playing it, so it never becomes a Round. It names
 * the track it skips, so a second click that crossed the first skips nothing more. In Joining the
 * last track stays, so Round 1 can always start: every path to the end goes through a Reveal, or a
 * voided Round, and the Host's *Final results* click.
 */
function skipTrack(state: SessionState, trackId: string): Decision {
  if (nextTrack(state)?.id !== trackId) return { state, effects: [] };
  if (state.phase === 'joining' && tracksLeft(state) === 1) return { state, effects: [] };
  return { state: { ...state, nextTrackIndex: state.nextTrackIndex + 1 }, effects: [BROADCAST] };
}

/**
 * Stops play between Rounds when tracks keep failing: back to the phase, and the Round shown in it,
 * that the Host started the Round from. The music pauses, in case a track still starts late.
 */
function stopPlay(state: SessionState): Decision {
  // Every Round starts with `startedFrom` set, so the fallback is only for the type.
  const { phase, round } = state.startedFrom ?? { phase: 'joining', round: null };
  return {
    state: { ...state, phase, round, startedFrom: null },
    effects: [{ type: 'pauseAudio' }, BROADCAST],
  };
}

/**
 * How many tracks of the Session have neither played nor been skipped: none in Setup, before the
 * Playlist is shuffled.
 */
export function tracksLeft({ tracks, nextTrackIndex }: SessionState): number {
  return tracks.length - nextTrackIndex;
}

/**
 * The track the next Round plays, which the Host Console shows as "Up next" between Rounds; `null`
 * in Setup, while a Round plays, or once every track has played or been skipped.
 */
export function nextTrack(state: SessionState): Track | null {
  if (!isBetweenRoundsPhase(state.phase)) return null;
  return state.tracks.at(state.nextTrackIndex) ?? null;
}

/**
 * Whether the Session waits for the Host's next Round: in Joining, before the first one, at a
 * Reveal, or after a voided Round.
 */
function isBetweenRoundsPhase(phase: Phase): phase is BetweenRoundsPhase {
  return phase === 'joining' || isAfterRound(phase);
}

/**
 * Starts the Round's timer at the first "playing" report for its track (ADR 0002), and schedules
 * its timeout: the Round opens, and the tracks that failed before it are forgotten. A later report,
 * or one for another Round or for a track it skipped, changes nothing.
 */
function startTimer(state: SessionState, number: number, trackId: string, now: number): Decision {
  const { phase, round } = state;
  if (phase !== 'round' || round?.number !== number || round.endsAt !== null) {
    return { state, effects: [] };
  }
  if (round.track.id !== trackId) return { state, effects: [] };
  return {
    state: {
      ...state,
      failedTracks: [],
      startedFrom: null,
      round: { ...round, endsAt: now + round.lengthMs },
    },
    effects: [{ type: 'scheduleTimeout', round: number, delayMs: round.lengthMs }, BROADCAST],
  };
}

/**
 * Plays the Round's track again after a Host Console refresh, which loses its audio: from
 * `startMs + (now − roundStart)`, where it would be had it never stopped. The timer runs on as it
 * was. Before the track first played, it starts from `startMs`, and the playing report still
 * starts the timer.
 */
function resumeMusic(state: SessionState, number: number, now: number): Decision {
  const { phase, round } = state;
  if (phase !== 'round' || round?.number !== number) return { state, effects: [] };
  return { state, effects: [replayTrack(round, now)] };
}

/** Plays the Round's track from where it would be by `now` had it never stopped: its start before it first played. */
function replayTrack(round: Round, now: number): Effect {
  const playedMs = round.endsAt === null ? 0 : now - (round.endsAt - round.lengthMs);
  return {
    type: 'playTrack',
    round: round.number,
    trackId: round.track.id,
    offsetMs: round.startMs + playedMs,
  };
}

/**
 * Stops the music, for `reason`: a stop of its own, which a reconnect asked for an earlier one no
 * longer answers. Music that was already stopped is still stopped, as after a failed reconnect.
 */
function musicStopped(state: SessionState, reason: string): Decision {
  return {
    state: {
      ...state,
      musicStop: { reason, reconnecting: false, reconnectFailed: state.musicStop !== null },
      musicStopCount: state.musicStopCount + 1,
    },
    effects: [BROADCAST],
  };
}

/** *Reconnect*: tries the music source again, once at a time, while the music is stopped. */
function reconnectMusic(state: SessionState): Decision {
  const { musicStop, musicStopCount } = state;
  if (!musicStop || musicStop.reconnecting) return { state, effects: [] };
  return {
    state: { ...state, musicStop: { ...musicStop, reconnecting: true } },
    effects: [{ type: 'reconnectMusicSource', stop: musicStopCount }, BROADCAST],
  };
}

/** Whether a reconnect asked for the `stop`th stop answers the music stop now. */
function answersStop(state: SessionState, stop: number): boolean {
  return state.musicStop !== null && state.musicStopCount === stop;
}

/** Keeps the music stopped after a failed reconnect, for `reason`: the Host may try again. */
function musicReconnectFailed(state: SessionState, stop: number, reason: string): Decision {
  if (!answersStop(state, stop)) return { state, effects: [] };
  return {
    state: { ...state, musicStop: { reason, reconnecting: false, reconnectFailed: true } },
    effects: [BROADCAST],
  };
}

/**
 * Lets Rounds start again once the music works after it stopped. A Round on plays its track again,
 * from where it would be by now, with its timer as it was; one still starting plays its track from
 * its start, skipped like any other if it fails to play in time.
 */
function musicReconnected(state: SessionState, stop: number, now: number): Decision {
  if (!answersStop(state, stop)) return { state, effects: [] };
  const reconnected = { ...state, musicStop: null };
  const { phase, round } = state;
  if (phase !== 'round' || !round) return { state: reconnected, effects: [BROADCAST] };
  const replay =
    round.endsAt === null
      ? playEffects(round.number, round.track, round.startMs)
      : [replayTrack(round, now)];
  return { state: reconnected, effects: [...replay, BROADCAST] };
}

/**
 * Whether a timeout for Round `number` is the current Round's: only a Round whose timer runs has
 * one. A New Session numbers its Rounds from 1 again, so the timeout of the last Session's Round 1
 * could otherwise end the new one before its track plays; once it plays, its own timeout replaces
 * any earlier one.
 */
function isTimingOut({ round }: SessionState, number: number): boolean {
  return round?.number === number && round.endsAt !== null;
}

/**
 * Ends the Round and reveals its track: on timeout, early when the Host asks, or once everyone has
 * finished. The music pauses (ADR 0002), the last draft of each field still open is
 * auto-submitted, and every Guess is judged and scored.
 */
function endRound(state: SessionState, now: number): Decision {
  const { phase, round } = state;
  if (phase !== 'round' || !round) return { state, effects: [] };
  const submitted = autoSubmitDrafts(round, now);
  const judgements = judgeRound(submitted);
  const scores: RoundScores = { round: round.number, byPlayer: scoreRound(submitted, judgements) };
  return {
    state: {
      ...state,
      phase: 'reveal',
      round: { ...submitted, judgements },
      roundScores: [...state.roundScores, scores],
    },
    effects: [{ type: 'pauseAudio' }, BROADCAST],
  };
}

/**
 * Voids the Round playing, once the Host confirmed: the music stops and it scores nothing. No
 * Reveal follows, so no display shows its track or Guesses but the Host Console, and the Session
 * waits between Rounds for the next one.
 */
function voidRound(state: SessionState): Decision {
  if (state.phase !== 'round') return { state, effects: [] };
  return { state: { ...state, phase: 'voided' }, effects: [{ type: 'pauseAudio' }, BROADCAST] };
}

/**
 * Ends the Session early, once Round 1 has started: no Round is left to play, so the Reveal, or the
 * voided Round, offers only *Final results*. A Round still playing is revealed first, as if the
 * Host ended it, so the Host gets one last look, and one last chance to overrule.
 */
function endSession(state: SessionState, now: number): Decision {
  if (state.phase !== 'round' && !isAfterRound(state.phase)) return { state, effects: [] };
  const ended = { ...state, nextTrackIndex: state.tracks.length };
  return state.phase === 'round' ? endRound(ended, now) : { state: ended, effects: [BROADCAST] };
}

/**
 * Shows the Results once no Round is left to play, from a Reveal or a voided Round: every path to
 * the end goes through the Host's *Final results* click, so the Host always sees the last Round
 * before the final Standings.
 */
function showResults(state: SessionState): Decision {
  if (!isAfterRound(state.phase) || tracksLeft(state) > 0) return { state, effects: [] };
  return { state: { ...state, phase: 'results' }, effects: [BROADCAST] };
}

/**
 * Flips the Judgement of one Guess on the current Reveal between right and wrong, when the Host
 * taps it, and rescores the Round: its Points, Speed Bonuses and Grades, and so the Standings. A second
 * flip puts the Judgement back and drops its "Host call" tag. A passed Guess can't be flipped, and
 * a Round is locked once the next one starts, or the Results show.
 */
function overruleGuess(
  state: SessionState,
  roundNumber: number,
  nickname: string,
  field: GuessField,
): Decision {
  const { phase, round, players } = state;
  const token = players.find((player) => player.nickname === nickname)?.token;
  if (phase !== 'reveal' || round?.number !== roundNumber || token === undefined) {
    return { state, effects: [] };
  }
  const judged = round.judgements?.[token];
  if (!judged || judged[field] === 'passed') return { state, effects: [] };
  const judgements = {
    ...round.judgements,
    [token]: { ...judged, [field]: judged[field] === 'right' ? 'wrong' : 'right' },
  };
  const hostCalls = isHostCall(round, token, field)
    ? round.hostCalls.filter((call) => call.token !== token || call.field !== field)
    : [...round.hostCalls, { token, field }];
  const rescored: RoundScores = { round: roundNumber, byPlayer: scoreRound(round, judgements) };
  return {
    state: {
      ...state,
      round: { ...round, judgements, hostCalls },
      roundScores: state.roundScores.map((scores) =>
        scores.round === roundNumber ? rescored : scores,
      ),
    },
    effects: [BROADCAST],
  };
}

/**
 * Starts a new Session from the Results without a server restart: back to Setup with the same
 * Playlist, unlocked, and settings, and no Player, Round or points. The music source keeps its
 * sign-in, and stays stopped if it was, and each old Player's token is revoked, so their Controller
 * joins again.
 */
function newSession(state: SessionState): Decision {
  if (state.phase !== 'results') return { state, effects: [] };
  const { playlists, playlist, settings, seed, musicStop, musicStopCount } = state;
  return {
    state: { ...initialSession(seed), playlists, playlist, settings, musicStop, musicStopCount },
    effects: [{ type: 'revokePlayerTokens' }, BROADCAST],
  };
}

/**
 * Submits the last draft of each field no one sent or passed, timed at the Round's end: when it
 * times out, even if the timeout is handled a little later, or `now` when it ends early.
 */
function autoSubmitDrafts(round: Round, now: number): Round {
  const endedAt = round.endsAt === null ? now : Math.min(now, round.endsAt);
  const submitted = round.drafts
    .filter((draft) => !isLocked(round, draft.token, draft.field))
    .map(({ token, field, text }): RoundGuess => ({
      token,
      field,
      guess: { status: 'sent', text },
      receivedAt: endedAt,
      autoSubmitted: true,
    }));
  return { ...round, guesses: [...round.guesses, ...submitted] };
}

/** Loads the Playlist the Host picked by `reference`, a listed Playlist's id or a pasted link. Locked after Setup. */
function pickPlaylist(state: SessionState, reference: string): Decision {
  if (state.phase !== 'setup') return { state, effects: [] };
  return {
    state: { ...state, playlist: { status: 'loading', id: reference } },
    effects: [{ type: 'loadPlaylist', reference }, BROADCAST],
  };
}

/** Whether `reference` is the Playlist still loading: a load for any other one finished too late. */
function isLoading(state: SessionState, reference: string): boolean {
  return state.playlist?.status === 'loading' && state.playlist.id === reference;
}

/**
 * Decides a join: the phase must be open, the Nickname valid and free, and a slot free.
 * The joining Controller is connected, so the Player starts online.
 *
 * A Nickname held by a Player offline for `DISCONNECT_GRACE_MS` or more is refused as `rejoinable`,
 * naming them, even in a full Session or at the Results: reclaiming it is *Rejoin as …?* (#52), a
 * `rejoinSession`, so the Player keeps their slot and Points instead of showing twice. One offline
 * for less is still taken, so another phone can't take over a Player whose phone just locked.
 */
function join(state: SessionState, rawNickname: string, token: PlayerToken, now: number): Decision {
  if (state.phase === 'setup') return refuse(state, 'setup');
  const nickname = rawNickname.trim();
  const holder = nicknameHolder(state, nickname);
  if (holder && isRejoinable(holder, now)) {
    return { state, effects: [], refusal: 'rejoinable', rejoinAs: holder.nickname };
  }
  if (state.phase === 'results') return refuse(state, 'ended');
  if (nickname.length < NICKNAME_LIMITS.min || nickname.length > NICKNAME_LIMITS.max) {
    return refuse(state, 'invalid');
  }
  if (holder) return refuse(state, 'taken');
  // One neon color per slot, so with none free the Session is full; a removed Player frees theirs.
  const color = PLAYER_COLORS.find((free) => state.players.every((other) => other.color !== free));
  if (!color) return refuse(state, 'full');
  const player: Player = {
    token,
    nickname,
    normalizedNickname: normalize(nickname),
    color,
    offlineSince: null,
  };
  return { state: { ...state, players: [...state.players, player] }, effects: [BROADCAST] };
}

/**
 * *Rejoin as …?* (#52): the Controller behind `token` takes over the offline Player who holds
 * `rawNickname`, after its phone lost their token. The Player keeps their slot, color, Points,
 * Guesses, Drafts and Host Calls under the new token, and comes back online; the old token is
 * revoked. An offline Player's token has no Controller holding it, so no Controller needs telling now.
 * It works at the Results too, so the phone shows the Player's final rank. A Player back online,
 * or offline for less than `DISCONNECT_GRACE_MS`, holds their Nickname; once no Player holds it,
 * the Controller joins with it instead.
 */
function rejoin(
  state: SessionState,
  rawNickname: string,
  token: PlayerToken,
  now: number,
): Decision {
  if (state.phase === 'setup') return refuse(state, 'setup');
  const holder = nicknameHolder(state, rawNickname);
  if (!holder) return join(state, rawNickname, token, now);
  if (!isRejoinable(holder, now)) return refuse(state, 'taken');
  const old = holder.token;
  const rekey = (other: PlayerToken) => (other === old ? token : other);
  const players = state.players.map((player) =>
    player === holder ? { ...player, token, offlineSince: null } : player,
  );
  const round = state.round && rekeyRound(state.round, rekey);
  // The Round play stops back at if the starting Round's tracks keep failing.
  const startedFrom = state.startedFrom && {
    ...state.startedFrom,
    round: state.startedFrom.round && rekeyRound(state.startedFrom.round, rekey),
  };
  const roundScores = state.roundScores.map((scores) => ({
    ...scores,
    byPlayer: rekeyRecord(scores.byPlayer, rekey),
  }));
  const revokedTokens = { ...state.revokedTokens, [old]: 'rejoined' as const };
  return endIfEveryoneFinished(
    { ...state, players, round, startedFrom, roundScores, revokedTokens },
    now,
  );
}

/** Whether another Controller may rejoin as `player`: offline for `DISCONNECT_GRACE_MS` or more at `now`. */
function isRejoinable({ offlineSince }: Player, now: number): boolean {
  return offlineSince !== null && now - offlineSince >= DISCONNECT_GRACE_MS;
}

/** `round` with every token passed through `rekey`. */
function rekeyRound(round: Round, rekey: (token: PlayerToken) => PlayerToken): Round {
  return {
    ...round,
    playerTokens: round.playerTokens.map(rekey),
    guesses: round.guesses.map((made) => ({ ...made, token: rekey(made.token) })),
    drafts: round.drafts.map((made) => ({ ...made, token: rekey(made.token) })),
    judgements: round.judgements && rekeyRecord(round.judgements, rekey),
    hostCalls: round.hostCalls.map((call) => ({ ...call, token: rekey(call.token) })),
  };
}

/** `record` with every key passed through `rekey`. */
function rekeyRecord<T>(
  record: Record<PlayerToken, T>,
  rekey: (token: PlayerToken) => PlayerToken,
): Record<PlayerToken, T> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [rekey(key), value]));
}

/**
 * Removes the Player with `nickname`, once the Host confirmed, in any phase: a duplicate or a
 * prank. Their token is revoked, and their slot, color and Nickname are free again, so joining
 * again makes them a new Player with no Points. During a Round their Guesses and Drafts go, and the
 * Round ends if everyone else it waits for has finished. A revealed Round keeps them, so an
 * overrule rescores it with the Speed Bonuses as they were won; no display lists them any more.
 */
function removePlayer(state: SessionState, nickname: string, now: number): Decision {
  const removed = state.players.find((player) => player.nickname === nickname);
  if (!removed) return { state, effects: [] };
  const { token } = removed;
  const players = state.players.filter((player) => player !== removed);
  const round =
    state.phase === 'round' && state.round ? withoutPlayer(state.round, token) : state.round;
  const revokedTokens = { ...state.revokedTokens, [token]: 'removed' as const };
  const decision = endIfEveryoneFinished({ ...state, players, revokedTokens, round }, now);
  const revoke: Effect = { type: 'revokePlayerToken', token };
  return { ...decision, effects: [revoke, ...decision.effects] };
}

/** `round` with the Player behind `token` no longer taking part: their Guesses and Drafts go too. */
function withoutPlayer(round: Round, token: PlayerToken): Round {
  return {
    ...round,
    playerTokens: round.playerTokens.filter((other) => other !== token),
    guesses: round.guesses.filter((made) => made.token !== token),
    drafts: round.drafts.filter((made) => made.token !== token),
  };
}

/**
 * Records a Player's Guess for one field of the current Round, timed at `now`, when the server
 * received it. Guessing opens with the first note, once the track plays (PRD #29), and ends at
 * the Reveal; a field locks once sent or passed.
 */
function guess(
  state: SessionState,
  token: PlayerToken,
  field: GuessField,
  made: Guess,
  now: number,
): Decision {
  const round = openRound(state, token, field, now);
  if (typeof round === 'string') return refuse(state, round);
  const guesses = [
    ...round.guesses,
    { token, field, guess: made, receivedAt: now, autoSubmitted: false },
  ];
  return endIfEveryoneFinished({ ...state, round: { ...round, guesses } }, now);
}

/**
 * Ends the Round as soon as everyone it waits for has finished, so no one waits for nothing;
 * otherwise just broadcasts the change.
 */
function endIfEveryoneFinished(state: SessionState, now: number): Decision {
  return everyoneFinished(state, now) ? endRound(state, now) : { state, effects: [BROADCAST] };
}

/**
 * A Player's grace period ended. If they are still offline, the Round no longer waits for them: it
 * ends if everyone else it waits for is done, and otherwise the Board's "4 of 6 are done" drops
 * them. Outside a Round, or once they are back, nothing changes.
 */
function graceEnded(state: SessionState, token: PlayerToken, now: number): Decision {
  if (everyoneFinished(state, now)) return endRound(state, now);
  const waitedFor = whoRoundWaitsFor(state, now)?.waitedFor;
  const droppedFromRound =
    !!waitedFor &&
    !!state.round?.playerTokens.includes(token) &&
    !waitedFor.some((player) => player.token === token);
  return { state, effects: droppedFromRound ? [BROADCAST] : [] };
}

/**
 * Whether a Round is playing, someone taking part is connected, and every Player it waits for is
 * done: see `whoRoundWaitsFor`.
 */
function everyoneFinished(state: SessionState, now: number): boolean {
  const waiting = whoRoundWaitsFor(state, now);
  // With no one connected, no one has finished: a dropped network must not end the Round.
  return (
    !!waiting &&
    waiting.waitedFor.some(({ offlineSince }) => offlineSince === null) &&
    waiting.done.length === waiting.waitedFor.length
  );
}

/**
 * The Players a playing Round waits for, and those of them who are _done_: they have sent or passed
 * both fields. It waits for the Players taking part who are connected, or went offline less than
 * `DISCONNECT_GRACE_MS` ago, even just before it; not for one who joined during it. `null` outside
 * a Round. The rule that ends a Round early, and the Board's "4 of 6 are done", both read it.
 */
export function whoRoundWaitsFor(
  { phase, round, players }: SessionState,
  now: number,
): { waitedFor: Player[]; done: Player[] } | null {
  if (phase !== 'round' || !round) return null;
  const waitedFor = players.filter(
    ({ token, offlineSince }) =>
      round.playerTokens.includes(token) &&
      (offlineSince === null || now - offlineSince < DISCONNECT_GRACE_MS),
  );
  const done = waitedFor.filter(({ token }) =>
    GUESS_FIELDS.every((field) => isLocked(round, token, field)),
  );
  return { waitedFor, done };
}

/**
 * Keeps what the Player has typed in one open field, trimmed, replacing their earlier draft of
 * it; an empty draft clears it. Only the Player's own snapshot shows it, so only it is pushed.
 */
function draft(
  state: SessionState,
  token: PlayerToken,
  field: GuessField,
  text: string,
  now: number,
): Decision {
  const round = openRound(state, token, field, now);
  if (typeof round === 'string') return refuse(state, round);
  const others = round.drafts.filter((other) => other.token !== token || other.field !== field);
  const trimmed = text.trim();
  const drafts = trimmed ? [...others, { token, field, text: trimmed }] : others;
  return {
    state: { ...state, round: { ...round, drafts } },
    effects: [{ type: 'pushToPlayer', token }],
  };
}

/**
 * The current Round, when the Player behind `token` may guess or draft `field` in it at `now`;
 * otherwise why they may not.
 */
function openRound(
  { phase, round, players }: SessionState,
  token: PlayerToken,
  field: GuessField,
  now: number,
): Round | GuessRefusal {
  if (phase !== 'round' || !round || round.endsAt === null || now >= round.endsAt) {
    return 'guessingClosed';
  }
  if (!isPlayer(players, token)) return 'notJoined';
  if (!round.playerTokens.includes(token)) return 'notInRound';
  if (isLocked(round, token, field)) return 'locked';
  return round;
}

/** Whether the Player behind `token` already sent or passed `field` in `round`. */
function isLocked(round: Round, token: PlayerToken, field: GuessField): boolean {
  return round.guesses.some((made) => made.token === token && made.field === field);
}

/** Whether the Host overruled the Guess the Player behind `token` made for `field` in `round`. */
export function isHostCall(round: Round, token: PlayerToken, field: GuessField): boolean {
  return round.hostCalls.some((call) => call.token === token && call.field === field);
}

/** Why this Session revoked `token`, or `undefined` when it never did. */
export function revocationOf(
  { revokedTokens }: SessionState,
  token: PlayerToken,
): Revocation | undefined {
  // A token comes from the phone: never read an inherited key such as `constructor`.
  return Object.hasOwn(revokedTokens, token) ? revokedTokens[token] : undefined;
}

/** The Player whose Nickname matches `rawNickname` after Guess normalization, if any. */
export function nicknameHolder(state: SessionState, rawNickname: string): Player | undefined {
  const normalizedNickname = normalize(rawNickname);
  return state.players.find((player) => player.normalizedNickname === normalizedNickname);
}

/** Whether `token` belongs to a Player of the Session. */
export function isPlayer(players: Player[], token: PlayerToken): boolean {
  return players.some((player) => player.token === token);
}

function refuse(state: SessionState, refusal: Refusal): Decision {
  return { state, effects: [], refusal };
}

/**
 * Marks the Player behind `token` online or offline. An unknown token changes nothing. Who is
 * connected decides who the Round waits for, so it ends if everyone it waits for has now finished.
 * A Player going offline is still waited for until their grace period ends, which is checked again
 * then, in whatever phase they left: a Round may start meanwhile.
 */
function setOnline(
  state: SessionState,
  token: PlayerToken,
  online: boolean,
  now: number,
): Decision {
  if (!isPlayer(state.players, token)) return { state, effects: [] };
  const offlineSince = online ? null : now;
  const players = state.players.map((player) =>
    player.token === token ? { ...player, offlineSince } : player,
  );
  const decision = endIfEveryoneFinished({ ...state, players }, now);
  if (online) return decision;
  const grace: Effect = { type: 'scheduleDisconnectGrace', token, delayMs: DISCONNECT_GRACE_MS };
  return { ...decision, effects: [grace, ...decision.effects] };
}
