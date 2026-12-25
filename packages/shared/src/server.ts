/**
 * Valibot schemas for what clients send, and which display may send each command. Only the server imports this entry,
 * so phones never download Valibot (#31). The main entry derives its types
 * from these schemas with type-only imports.
 */
import * as v from 'valibot';
import {
  type Command,
  type Display,
  DISPLAYS,
  FIXED_OFFSET_SECONDS,
  GUESS_FIELDS,
  MAX_GUESS_LENGTH,
  MAX_PLAYLIST_LINK_LENGTH,
  ROUND_LENGTH_SECONDS,
  START_POSITIONS,
} from './index.js';

/** The longest raw Nickname accepted before trimming: well past the limit, so the core words the refusal. */
const MAX_NICKNAME_INPUT_LENGTH = 100;

/** The longest reason the Host Console may give for its audio stopping: a sentence for the Host. */
const MAX_MUSIC_STOP_REASON_LENGTH = 300;

/** A Round's number, which commands name so one that crossed the Round's end changes nothing: 1 for the first. */
const RoundNumberSchema = v.pipe(v.number(), v.integer(), v.minValue(1));

export const DisplayAuthSchema = v.object({
  display: v.picklist(DISPLAYS),
  /** A Player Controller reconnects with the token the server issued at join. */
  playerToken: v.optional(v.string()),
});

export const RoundSettingsSchema = v.object({
  roundLengthSeconds: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(ROUND_LENGTH_SECONDS.min),
    v.maxValue(ROUND_LENGTH_SECONDS.max),
    v.multipleOf(ROUND_LENGTH_SECONDS.step),
  ),
  /** Only a `fixed` start uses it, but it is kept so switching back restores it. */
  fixedOffsetSeconds: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(FIXED_OFFSET_SECONDS.min),
    v.maxValue(FIXED_OFFSET_SECONDS.max),
    v.multipleOf(FIXED_OFFSET_SECONDS.step),
  ),
  startPosition: v.picklist(START_POSITIONS),
});

export const CommandSchema = v.variant('type', [
  v.object({ type: v.literal('listPlaylists') }),
  v.object({ type: v.literal('pickPlaylist'), playlistId: v.pipe(v.string(), v.nonEmpty()) }),
  /** A Playlist link the Host pasted: the music source reads it, so the schema only bounds it. */
  v.object({
    type: v.literal('pickPlaylistLink'),
    link: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(MAX_PLAYLIST_LINK_LENGTH)),
  }),
  v.object({ type: v.literal('startSession') }),
  v.object({ type: v.literal('backToSetup') }),
  v.object({ type: v.literal('setRoundSettings'), settings: RoundSettingsSchema }),
  v.object({ type: v.literal('startRound') }),
  /** *Skip* the track up next between Rounds, named by its id so a repeated click skips no more. */
  v.object({ type: v.literal('skipTrack'), trackId: v.pipe(v.string(), v.nonEmpty()) }),
  /** *End Round early*: the same as a timeout. */
  v.object({ type: v.literal('endRound') }),
  /** *Void Round*, once the Host confirms: the music stops and the Round scores nothing. */
  v.object({ type: v.literal('voidRound') }),
  /** *End Session* after the first Round: reveals the Round playing, and leaves no Round to play. */
  v.object({ type: v.literal('endSession') }),
  /** *Final results*, from a Reveal with no Round left to play: the Session's last screen. */
  v.object({ type: v.literal('showResults') }),
  /** *New Session* from the Results: Setup again, with the same Playlist and settings, and no Player. */
  v.object({ type: v.literal('newSession') }),
  /**
   * The Host taps a Guess on the current Reveal to flip its Judgement between right and wrong. It
   * names the Round, so a tap that crossed the next Round's start overrules nothing, and the Player
   * by Nickname, which is unique in the Session; the Host Console never sees tokens.
   */
  v.object({
    type: v.literal('overruleGuess'),
    round: RoundNumberSchema,
    nickname: v.pipe(v.string(), v.nonEmpty(), v.maxLength(MAX_NICKNAME_INPUT_LENGTH)),
    field: v.picklist(GUESS_FIELDS),
  }),
  /**
   * *Remove Player*, once the Host confirms, named by their Nickname: the Host Console sees no
   * token, and no two Players share a Nickname.
   */
  v.object({
    type: v.literal('removePlayer'),
    nickname: v.pipe(v.string(), v.nonEmpty(), v.maxLength(MAX_NICKNAME_INPUT_LENGTH)),
  }),
  /**
   * The Host Console's player reports the Round's track playing: its timer starts then (ADR 0002).
   * It names the track, so a report for one the server already skipped opens no Round.
   */
  v.object({
    type: v.literal('trackPlaying'),
    round: RoundNumberSchema,
    trackId: v.pipe(v.string(), v.nonEmpty()),
  }),
  /**
   * *Click to resume music*, after a Host Console refresh mid-Round: the server plays the Round's
   * track on it again, from where it would be by now. It names the Round, so a click that crossed
   * the Round's end resumes nothing.
   */
  v.object({
    type: v.literal('resumeMusic'),
    round: RoundNumberSchema,
  }),
  /**
   * *Reconnect*, or a Host Console opening while the music is stopped, such as back from *Sign in
   * again*: the server tries the music source again.
   */
  v.object({ type: v.literal('reconnectMusic') }),
  /**
   * The Host Console's audio stopped working mid-Session, such as Spotify signing its player out:
   * the music stops as it does for a failure the server sees, with `reason` for the Host to act on.
   */
  v.object({
    type: v.literal('musicStopped'),
    reason: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(MAX_MUSIC_STOP_REASON_LENGTH)),
  }),
  /**
   * The Nickname is checked by the Session core, which trims it and words a refusal the Player
   * can read; the schema only bounds it, so a phone can't send megabytes.
   */
  v.object({
    type: v.literal('joinSession'),
    nickname: v.pipe(v.string(), v.maxLength(MAX_NICKNAME_INPUT_LENGTH)),
  }),
  /**
   * *Rejoin as …?*, once a join was refused because an offline Player holds the Nickname: the
   * Controller takes that Player over under a new token, keeping their Points (#52).
   */
  v.object({
    type: v.literal('rejoinSession'),
    nickname: v.pipe(v.string(), v.maxLength(MAX_NICKNAME_INPUT_LENGTH)),
  }),
  /** The Player Controller sends a Guess for one field, which locks it. The Send button needs text. */
  v.object({
    type: v.literal('sendGuess'),
    field: v.picklist(GUESS_FIELDS),
    text: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(MAX_GUESS_LENGTH)),
  }),
  /**
   * What the Player has typed in one field so far, sent as they type: at the Round's end the
   * last draft of each field still open is auto-submitted. An empty draft clears it.
   */
  v.object({
    type: v.literal('draftGuess'),
    field: v.picklist(GUESS_FIELDS),
    text: v.pipe(v.string(), v.trim(), v.maxLength(MAX_GUESS_LENGTH)),
  }),
  /** The Player Controller passes one field, which locks it. */
  v.object({ type: v.literal('passGuess'), field: v.picklist(GUESS_FIELDS) }),
]);

/**
 * The display each command may come from. The Host Console sends Host commands,
 * the Board sends none, and Player commands come only from Player Controllers.
 * Keyed by every command `type`, so a command added without its sender fails to compile.
 */
export const COMMAND_SENDERS: Readonly<Record<Command['type'], Display>> = {
  listPlaylists: 'host',
  pickPlaylist: 'host',
  pickPlaylistLink: 'host',
  startSession: 'host',
  backToSetup: 'host',
  setRoundSettings: 'host',
  startRound: 'host',
  skipTrack: 'host',
  trackPlaying: 'host',
  resumeMusic: 'host',
  reconnectMusic: 'host',
  musicStopped: 'host',
  endRound: 'host',
  voidRound: 'host',
  endSession: 'host',
  showResults: 'host',
  newSession: 'host',
  overruleGuess: 'host',
  removePlayer: 'host',
  joinSession: 'play',
  rejoinSession: 'play',
  draftGuess: 'play',
  sendGuess: 'play',
  passGuess: 'play',
};
