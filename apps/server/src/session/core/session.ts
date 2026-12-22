import {
  type Command,
  DEFAULT_ROUND_SETTINGS,
  MAX_PLAYERS,
  NICKNAME_LIMITS,
  normalize,
  type Phase,
  PLAYER_COLORS,
  type PlayerColor,
  type PlayerToken,
  type PlaylistList,
  type PlaylistPick,
  type PlaylistSummary,
  type RoundSettings,
} from '@blindspot/shared';
import type { LoadedPlaylist, Track } from '../../music/music-source.js';
import { shuffle } from './shuffle.js';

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
  /** Whether a Player Controller currently holds the token open. */
  online: boolean;
}

export interface SessionState {
  phase: Phase;
  playlists: PlaylistList | null;
  /** The Playlist the Host picked in Setup, `null` until they pick one. */
  playlist: PickedPlaylist | null;
  /** The Session's tracks, snapshotted and shuffled from the Playlist at *Start Session*; empty in Setup. */
  tracks: Track[];
  /** Read when each Round starts, so a change applies from the next Round. */
  settings: RoundSettings;
  /** Feeds the shuffle, so the core needs no randomness of its own. */
  seed: number;
  /** The Players who joined, in join order. */
  players: Player[];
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
  | { type: 'playerDisconnected'; token: PlayerToken };

/**
 * A command the core decides on. `joinSession` carries the token the gateway
 * generated for the join from the Player's connected Controller: the core stays
 * pure and never invents a token itself.
 */
export type SessionCommand =
  | Exclude<Command, { type: 'joinSession' }>
  | { type: 'joinSession'; nickname: string; token: PlayerToken }
  | AdapterCommand;

/** Why a join was refused, for the gateway to word into a message. */
export type JoinRefusal = 'setup' | 'full' | 'taken' | 'invalid';

export type Effect =
  /** Push a fresh snapshot to every connected display. */
  | { type: 'broadcast' }
  /** Ask the music source for the Playlists, then report back with `playlistsListed` or `playlistsListFailed`. */
  | { type: 'listPlaylists' }
  /**
   * Load one Playlist from the music source by `reference`, a listed Playlist's id or a pasted link,
   * then report back with `playlistLoaded` or `playlistLoadFailed`.
   */
  | { type: 'loadPlaylist'; reference: string };

export interface Decision {
  state: SessionState;
  effects: Effect[];
  /** Why a join was refused, for the gateway to answer the Player Controller with. Absent otherwise. */
  refusal?: JoinRefusal;
}

/** A Session in Setup. The adapter picks `seed` at random; a test fixes it. */
export function initialSession(seed: number): SessionState {
  return {
    phase: 'setup',
    playlists: null,
    playlist: null,
    tracks: [],
    settings: DEFAULT_ROUND_SETTINGS,
    seed,
    players: [],
  };
}

const BROADCAST: Effect = { type: 'broadcast' };

export function decide(state: SessionState, command: SessionCommand, now: number): Decision {
  void now; // No rule needs the time yet: Round timing will.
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
      return { state: { ...state, phase: 'joining', tracks, seed }, effects: [BROADCAST] };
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
      return { state: { ...state, phase: 'setup', tracks: [] }, effects: [BROADCAST] };
    case 'setRoundSettings':
      // Allowed in every phase: the settings apply from the next Round.
      return { state: { ...state, settings: command.settings }, effects: [BROADCAST] };
    case 'joinSession':
      return join(state, command.nickname, command.token);
    case 'playerConnected':
      return setOnline(state, command.token, true);
    case 'playerDisconnected':
      return setOnline(state, command.token, false);
  }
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
 * A Nickname held by an offline Player is refused too: reclaiming it is *Rejoin as …?*
 * (PRD #29), which revokes the old token. Until that exists, a second Player with the
 * same Nickname would take another slot and show twice on the Host Console.
 */
function join(state: SessionState, rawNickname: string, token: PlayerToken): Decision {
  if (state.phase === 'setup') return refuse(state, 'setup');
  const nickname = rawNickname.trim();
  if (nickname.length < NICKNAME_LIMITS.min || nickname.length > NICKNAME_LIMITS.max) {
    return refuse(state, 'invalid');
  }
  if (state.players.length >= MAX_PLAYERS) return refuse(state, 'full');
  const normalizedNickname = normalize(nickname);
  if (state.players.some((player) => player.normalizedNickname === normalizedNickname)) {
    return refuse(state, 'taken');
  }
  const player: Player = {
    token,
    nickname,
    normalizedNickname,
    color: freeColor(state.players),
    online: true,
  };
  return { state: { ...state, players: [...state.players, player] }, effects: [BROADCAST] };
}

/**
 * The first palette color no Player holds, so colors stay distinct when a
 * Player leaves and another joins. A join below `MAX_PLAYERS` always finds one.
 */
function freeColor(players: Player[]): PlayerColor {
  const taken = new Set(players.map((player) => player.color));
  const color = PLAYER_COLORS.find((candidate) => !taken.has(candidate));
  if (!color) throw new Error('Every Player color is taken');
  return color;
}

function refuse(state: SessionState, refusal: JoinRefusal): Decision {
  return { state, effects: [], refusal };
}

/** Marks the Player behind `token` online or offline. An unknown token changes nothing. */
function setOnline(state: SessionState, token: PlayerToken, online: boolean): Decision {
  if (!state.players.some((player) => player.token === token)) {
    return { state, effects: [] };
  }
  return {
    state: {
      ...state,
      players: state.players.map((player) =>
        player.token === token ? { ...player, online } : player,
      ),
    },
    effects: [BROADCAST],
  };
}
