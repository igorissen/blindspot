import type { InferOutput } from 'valibot';
import type { CommandSchema, DisplayAuthSchema, RoundSettingsSchema } from './server.js';

/** The three displays Blindspot serves, by the path each one is opened at. */
export const DISPLAYS = ['host', 'board', 'play'] as const;

export type Display = (typeof DISPLAYS)[number];

/** Each display by its glossary name, for messages a person reads. */
export const DISPLAY_NAMES: Record<Display, string> = {
  host: 'Host Console',
  board: 'Board',
  play: 'Player Controller',
};

/**
 * The states a Session moves through (ADR 0003). A voided Round ends in `voided` instead of a
 * Reveal: between Rounds like a Reveal, but with nothing shown or scored.
 */
export type Phase = 'setup' | 'joining' | 'round' | 'reveal' | 'voided' | 'results';

/**
 * Whether a Round has just ended and the Session waits for the Host: at its Reveal, or once it was
 * voided. From there the Host starts the next Round, or shows the Results once none is left.
 */
export function isAfterRound(phase: Phase): boolean {
  return phase === 'reveal' || phase === 'voided';
}

/** What a display sends in the Socket.IO handshake `auth` to say which display it is. */
export type DisplayAuth = InferOutput<typeof DisplayAuthSchema>;

/** The commands a display sends on the `command` event. */
export type Command = InferOutput<typeof CommandSchema>;

/** A Player Controller's Send or Pass of one Guess field, which locks it. */
export type GuessCommand = Extract<Command, { type: 'sendGuess' | 'passGuess' }>;

/** A Player Controller's Draft of one Guess field: what the Player has typed in it so far. */
export type DraftCommand = Extract<Command, { type: 'draftGuess' }>;

/**
 * How each Round plays: its length, and where in the track it starts. The Host
 * may change them at any time; they apply from the next Round.
 */
export type RoundSettings = InferOutput<typeof RoundSettingsSchema>;

/** Where a Round starts in its track: from the start, at a fixed offset, or at random between 20% and 60% of it. */
export type StartPosition = RoundSettings['startPosition'];

export const START_POSITIONS = ['start', 'fixed', 'random'] as const;

/** The limits of each Round setting, in whole seconds. */
export const ROUND_LENGTH_SECONDS = { min: 10, max: 90, step: 5 } as const;
export const FIXED_OFFSET_SECONDS = { min: 0, max: 120, step: 5 } as const;

/** Where a random start falls, as fractions of the track. */
export const RANDOM_START_FRACTION = { min: 0.2, max: 0.6 } as const;

export const DEFAULT_ROUND_SETTINGS: RoundSettings = {
  roundLengthSeconds: 30,
  startPosition: 'start',
  fixedOffsetSeconds: 30,
};

/**
 * The 12 neon colors a Player's avatar can take on the Board, one per Player slot.
 * The first six are the dance-party canvas's (#13); the other six extend it with
 * hues far enough from those to tell apart on a TV across the room. Each reads at 4.5:1 against the
 * Player Controller's dark stage, as text on it and under a dark initial on an avatar (#114).
 */
export const PLAYER_COLORS = [
  '#FF2E93',
  '#1FE5FF',
  '#FFD23F',
  '#B6FF3B',
  '#FF8A3D',
  '#A98BFF',
  '#FF4040',
  '#2BFFB0',
  '#4873FF',
  '#E650FF',
  '#FFFFFF',
  '#FFB0A0',
] as const;

/** A Player's neon color on the Board, one of the 12 in `PLAYER_COLORS`. */
export type PlayerColor = (typeof PLAYER_COLORS)[number];

/** At most one Player per neon color, so 12 Players per Session; a 13th join is refused. */
export const MAX_PLAYERS = PLAYER_COLORS.length;

/** A Nickname is trimmed and must be 1–16 characters long. */
export const NICKNAME_LIMITS = { min: 1, max: 16 } as const;

/**
 * The secret the server issues a Player at join. Their Player Controller keeps it
 * and reconnects with it; only that Controller's snapshot ever carries it.
 */
export type PlayerToken = string;

/**
 * The lowercase letters that carry an accent-like mark but don't decompose into a letter and an
 * accent, with the letters each folds to.
 */
const FOLDED_LETTERS: Record<string, string> = {
  ø: 'o',
  æ: 'ae',
  ß: 'ss',
  œ: 'oe',
  ł: 'l',
  đ: 'd',
};
const FOLDED_LETTER = new RegExp(`[${Object.keys(FOLDED_LETTERS).join('')}]`, 'g');

/** The combining accents Latin letters take, such as the acute in "é": the only marks folded away. */
const LATIN_ACCENT = /[\u0300-\u036f]/g;

/**
 * Marks that never change a letter: enclosing marks such as the keycap in "1️⃣", and variation
 * selectors such as the U+FE0F that asks for "❤️" in color.
 */
const PRESENTATION_MARK = /[\p{Me}\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu;

/**
 * The Guess normalization (#8): lowercase, no Latin accents, ø, æ, ß, œ, ł and đ folded to o, ae, ss,
 * oe, l and d, `&`→`and`, no punctuation, collapsed whitespace, no leading "The". Nicknames are
 * compared after it, so "Alice", "ALICE" and " Álice! " all collide, and so do "Bjørn" and "Bjorn".
 * Marks that change a letter in other scripts, such as the dakuten in "ガ" or Devanagari vowel
 * signs, are kept, and the result is recomposed (NFC), so Hangul comes back as whole syllables and
 * decomposed spellings match precomposed ones (#83). Marks that only style an emoji, such as the
 * U+FE0F in "❤️", go with the symbols.
 */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(FOLDED_LETTER, (letter) => FOLDED_LETTERS[letter])
    .normalize('NFD')
    .replace(LATIN_ACCENT, '')
    .normalize('NFC')
    .replace(PRESENTATION_MARK, '')
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the /, '');
}

/** The two fields a Player guesses each Round. Pink always means Title, and cyan always means Artist (#13). */
export const GUESS_FIELDS = ['title', 'artist'] as const;

export type GuessField = (typeof GUESS_FIELDS)[number];

/** The longest Guess a Player may send, after trimming: well past any track title. */
export const MAX_GUESS_LENGTH = 200;

/** A Player's Guess for one field, locked once made: the text they sent, or that they passed. */
export type Guess = { status: 'sent'; text: string } | { status: 'passed' };

/** A Player's Guesses in a Round, one per field: `null` while that field is still open. */
export type PlayerGuesses = Record<GuessField, Guess | null>;

/** What a Player has typed and not sent in each field of a Round: empty when nothing. */
export type PlayerDrafts = Record<GuessField, string>;

/**
 * How a Guess is judged at the Reveal (#42): right or wrong against the track, or passed when the
 * Player passed that field or made no Guess in it.
 */
export type Judgement = 'right' | 'wrong' | 'passed';

/** A Player's Judgements in a Round, one per field. */
export type PlayerJudgements = Record<GuessField, Judgement>;

/**
 * A Player's display-only grade for a Round, by the points they scored in it (#43): Perfect for 4
 * or more, Great for 3, Good for 1–2, Missed for 0.
 */
export type Grade = 'perfect' | 'great' | 'good' | 'missed';

/**
 * What a Player scored in a Round at its Reveal (#43): 1 point per right field, plus the speed
 * bonus each field earned them, and the grade those points earn.
 */
export interface RoundScore {
  /** Every point of the Round, speed bonuses included. */
  points: number;
  grade: Grade;
}

/**
 * What a Player scored in a Round, as only their own Player Controller sees it (#112): with the
 * points each field earned, its right Guess's point plus its speed bonus, which add up to `points`.
 */
export interface OwnRoundScore extends RoundScore {
  fieldPoints: Record<GuessField, number>;
}

/** One Player's Guesses in a Round, by Nickname. */
export interface NamedGuesses {
  nickname: string;
  guesses: PlayerGuesses;
  /** How each field is judged: `null` until the Reveal, which alone judges them. */
  judgements: PlayerJudgements | null;
  /** What the Player scored in the Round: `null` until the Reveal, which alone scores it. */
  score: RoundScore | null;
  /**
   * Which fields the Host overruled at the Reveal, flipping their Judgement: every display tags
   * those Guesses "Host call". All `false` until then.
   */
  hostCalls: Record<GuessField, boolean>;
}

/** One Player's Guesses as the Board reveals them, beside their neon avatar. */
export interface BoardNamedGuesses extends NamedGuesses {
  color: PlayerColor;
}

/**
 * What the Board shows of one Guess before the Reveal: that it was sent or passed, and how long
 * after the Round opened, when its track started playing. Never its text (ADR 0003).
 */
export interface RaceMark {
  status: Guess['status'];
  elapsedMs: number;
}

/** One Player's card in the Board's submission race: a mark per field, `null` while it is open. */
export interface RacingPlayer extends BoardPlayerCard {
  marks: Record<GuessField, RaceMark | null>;
}

/**
 * The server's acknowledgement of a command. A join refused because an offline Player holds the
 * Nickname names that Player in `rejoinAs`, as they appear, so the Player Controller can offer
 * *Rejoin as …?* (#52).
 */
export type CommandAck = { ok: true } | { ok: false; error: string; rejoinAs?: string };

/** Fields every snapshot carries. `serverNow` lets a display line its countdown up with the server's clock. */
interface SnapshotBase {
  phase: Phase;
  serverNow: number;
}

/** The longest Playlist link the Host Console may paste: share links are far shorter. */
export const MAX_PLAYLIST_LINK_LENGTH = 500;

/** A Playlist the Host can pick, as the music source lists it. */
export interface PlaylistSummary {
  id: string;
  name: string;
  /** Every item in the Playlist, including those a load would skip, or `null` when the music source can't tell. */
  itemCount: number | null;
  /** Why the Host can't pick this Playlist, shown beside it greyed out; `null` when they can. */
  unavailableReason: string | null;
}

/** The Playlists offered on the Host Console Setup screen, once the Host Console has asked for them. */
export type PlaylistList =
  | { status: 'loading' }
  | { status: 'listed'; playlists: PlaylistSummary[] }
  | { status: 'failed'; error: string };

/**
 * The Playlist the Host picked. While it loads, or once it failed, `id` is what
 * the Host picked: a listed Playlist's id or the link they pasted. Once loaded it shows how many tracks the
 * Session can play and how many were skipped (unplayable tracks, episodes,
 * local files). It is locked from *Start Session* until *Back to Setup*.
 */
export type PlaylistPick =
  | { status: 'loading'; id: string }
  | { status: 'loaded'; id: string; name: string; loadedCount: number; skippedCount: number }
  | { status: 'failed'; id: string; error: string };

/**
 * Whether the Host has signed in to the `MusicSource`. The in-memory fake needs
 * no sign-in. After a failed sign-in, `error` says why, for the Host Console to show.
 */
export type SignIn =
  { status: 'notNeeded' } | { status: 'signedOut'; error: string | null } | { status: 'signedIn' };

/**
 * A Player as the Host Console sees them: their Nickname, their neon color, whether they are online,
 * and their score.
 */
export interface PlayerSummary {
  nickname: string;
  /** The Player's neon color, the one the Board shows them in. */
  color: PlayerColor;
  online: boolean;
  /** Every point the Player has scored in the Session (#43). */
  points: number;
}

/** A Player as the Board sees them: their Nickname and neon color. */
export interface BoardPlayerSummary {
  nickname: string;
  color: PlayerColor;
}

/** A Player's card on the Board, dimmed while they are offline. */
export interface BoardPlayerCard extends BoardPlayerSummary {
  online: boolean;
}

/**
 * Where a Player stands in the Session (#43): their points so far and their rank, 1 for the most.
 * Players with as many points share a rank, and the next rank skips past them; at the Results,
 * ties go to the lowest total time over right Guesses first (#47).
 */
export interface Standing {
  points: number;
  rank: number;
}

/** One Player's line in the standings the Board shows, beside their neon avatar. */
export interface BoardStanding extends BoardPlayerSummary, Standing {
  /**
   * Whether the Player has taken part in no Round yet, having joined during the last one or since
   * it: the Board tags their line "New".
   */
  isNew: boolean;
}

/**
 * A Round's countdown: the Round ends at `roundEndsAt` on the server's clock, which
 * `serverNow` lets a display line up with. It is `null` until the track is playing.
 */
export interface RoundTimer {
  /** 1 for the first Round of the Session. */
  number: number;
  roundEndsAt: number | null;
}

/**
 * What the Board shows above a Round's countdown, "Round 3 of 6" and "4 of 6 are done", and a
 * Player Controller once its Player is locked in: "4 of 6 are done". The counts come from the rule
 * that ends a Round early, so they reach "6 of 6" exactly when it ends.
 */
export interface RoundCounts {
  /**
   * How many Rounds the Session has if every track left plays: this Round's number plus the tracks
   * with no Round yet. It shrinks when the Host skips a track or voids a Round.
   */
  roundCount: number;
  /**
   * The Players the Round waits for: those taking part who are connected, or went offline less
   * than 10 seconds ago.
   */
  waitedFor: number;
  /** How many of the Players it waits for are done: they have sent or passed both fields. */
  done: number;
}

/** What the Reveal shows of a track: never on the Board or a Player Controller before it (ADR 0003). */
export interface TrackDetails {
  title: string;
  /** Every credited artist, in credit order. */
  artists: string[];
  coverUrl: string | null;
}

/**
 * A track as the Host Console shows it, with its id: a Skip names the track up next by it, and the
 * Host Console's audio waits for the Round's track by it.
 */
export interface HostTrack extends TrackDetails {
  id: string;
}

/** The track the next Round plays, as the Host Console shows it between Rounds. */
export type UpNext = HostTrack;

/**
 * The music the Host Console plays while no Round's track is playing (ADR 0006): the Lobby Theme
 * in Joining, the Reveal Theme at each Reveal, and the Results Theme at the Results.
 */
export const THEMES = ['lobby', 'reveal', 'results'] as const;

export type Theme = (typeof THEMES)[number];

/** The Spotify track each Theme plays in the Session, by id: picked at random when it was created. */
export type ThemeTracks = Record<Theme, string>;

export interface HostSnapshot extends SnapshotBase {
  signIn: SignIn;
  /** `null` until the Host Console asks for the Playlists. */
  playlists: PlaylistList | null;
  playlist: PlaylistPick | null;
  settings: RoundSettings;
  /** The Players who joined, in join order. */
  players: PlayerSummary[];
  /**
   * The current Round with its track and every Player's Guesses as they arrive, in join order,
   * which the Host Console always shows; `null` before the first Round.
   */
  round: (RoundTimer & { track: HostTrack; guesses: NamedGuesses[] }) | null;
  /**
   * How many tracks of the Session have no Round yet, so *Start Round* is unavailable once it is 0;
   * 0 in Setup, before the Playlist is shuffled.
   */
  tracksLeft: number;
  /**
   * The track the next Round plays, between Rounds (Joining and the Reveal), so the Host can skip
   * it; `null` in Setup, while a Round plays, or once every track has played or been skipped.
   */
  upNext: UpNext | null;
  /** Every Player's final Standing, best first, at the Results; `null` until then. */
  standings: HostStanding[] | null;
  /**
   * The tracks that failed to play in a row since a track last played, oldest first: each was
   * skipped before its Round opened, with a toast.
   */
  failedTracks: TrackDetails[];
  /**
   * Whether play stopped between Rounds because too many tracks failed to play in a row, until the
   * Host starts a Round again. Play also stops, with this `false`, once no track is left to try.
   */
  playbackStopped: boolean;
  /**
   * Why the music stopped working, such as the Host's sign-in running out, or `null` while it works:
   * the Host Console shows "Music stopped" with *Sign in again* and *Reconnect*, and *Start Round* is
   * unavailable until it works again. A Round already on is never voided for it.
   */
  musicStop: MusicStop | null;
  /**
   * The Spotify track each Theme plays in this Session. Only the Host Console, which plays them,
   * ever sees them: the Board and the Player Controllers play and show nothing of the Themes.
   */
  themeTracks: ThemeTracks;
}

/** The music stopped working, as the Host Console shows it until a reconnect works. */
export interface MusicStop {
  /** Why, as the music source words it for the Host to act on. */
  reason: string;
  /** Whether a reconnect is being tried: *Reconnect* waits for it. */
  reconnecting: boolean;
  /** Whether the last reconnect failed: the banner then says the music is still stopped. */
  reconnectFailed: boolean;
}

/** One Player's line in the final Standings the Host Console shows. */
export interface HostStanding extends Standing {
  nickname: string;
}

export interface BoardSnapshot extends SnapshotBase {
  /** The Join URL, which the Board shows as a QR code between Rounds: in Joining and at the Reveal. */
  joinUrl: string;
  /** The Players who joined, in join order, each with their neon color and whether they are online. */
  players: BoardPlayerCard[];
  /** The current Round's countdown, without its track; `null` before the first Round. */
  round: RoundTimer | null;
  /**
   * While a Round is on, which field each Player taking part has sent or passed and when, in join
   * order, without any Guess text; `null` in every other phase.
   */
  race: RacingPlayer[] | null;
  /**
   * While a Round is on, where it stands in the Session and how many of the Players it waits for
   * are done; `null` in every other phase.
   */
  counts: RoundCounts | null;
  /** The track, once the Round is revealed; `null` until then. */
  reveal: TrackDetails | null;
  /** Every Player's Guesses, in join order, once the Round is revealed; `null` until then. */
  revealedGuesses: BoardNamedGuesses[] | null;
  /**
   * Every Player's standing in the Session, most points first, at the Reveal, and at the Results,
   * where ties go to the lowest total time over right Guesses; `null` in every other phase.
   */
  standings: BoardStanding[] | null;
}

/** The Player a Player Controller belongs to, as only that Controller sees them. */
export interface OwnPlayer {
  nickname: string;
  token: PlayerToken;
  /** The Player's neon color, the one the Board shows them in. */
  color: PlayerColor;
  /** The Player's points in the Session so far, in every phase: 0 before they score. */
  points: number;
}

/** A Player's own Standing, with how many Players the Standings rank: "number 2 of 6". */
export interface OwnStanding extends Standing {
  playerCount: number;
}

/** A Player at rank 1 in the final Standings, as the Player Controllers show them at the Results. */
export interface Winner {
  nickname: string;
  points: number;
}

export interface PlayerSnapshot extends SnapshotBase {
  /** The Player this Controller belongs to, `null` until they join. */
  you: OwnPlayer | null;
  /** The current Round's countdown, without its track; `null` before the first Round. */
  round: RoundTimer | null;
  /** The track, once the Round is revealed; `null` until then. */
  reveal: TrackDetails | null;
  /**
   * While a Round is on, how many of the Players it waits for are done, the same counts the Board
   * shows; `null` in every other phase. They carry no Guess text.
   */
  counts: RoundCounts | null;
  /** This Player's own Guesses in the current Round; `null` before their first Round. */
  yourGuesses: PlayerGuesses | null;
  /**
   * This Player's own Drafts while a Round they take part in is on, so a reload restores what they
   * typed; `null` in every other phase. No other display ever sees them.
   */
  yourDrafts: PlayerDrafts | null;
  /** Every Player's Guesses, in join order, once the Round is revealed; `null` until then. */
  revealedGuesses: NamedGuesses[] | null;
  /**
   * This Player's own points and rank in the Session at the Reveal, and their final rank at the
   * Results, each with how many Players are ranked; `null` in every other phase.
   */
  yourStanding: OwnStanding | null;
  /**
   * What this Player scored in the revealed Round, field by field; `null` before the Reveal, or
   * when they took no part in the Round.
   */
  yourRoundScore: OwnRoundScore | null;
  /**
   * How many tracks of the Session have no Round yet: at the Reveal of the last one, the Results
   * come next, not a Round.
   */
  tracksLeft: number;
  /**
   * Every Player at rank 1 in the final Standings, in Standings order, at the Results: the Board
   * shows them too. `null` in every other phase.
   */
  winners: Winner[] | null;
}

/** The snapshot each display receives on the `snapshot` event, filtered for its role. */
export interface SnapshotFor {
  host: HostSnapshot;
  board: BoardSnapshot;
  play: PlayerSnapshot;
}

/** The displays that open only on the laptop running Blindspot, one of each at a time (ADR 0003). */
export const LAPTOP_DISPLAYS = ['host', 'board'] as const satisfies readonly Display[];

export type LaptopDisplay = (typeof LAPTOP_DISPLAYS)[number];

export function isLaptopDisplay(display: Display): display is LaptopDisplay {
  return (LAPTOP_DISPLAYS as readonly Display[]).includes(display);
}

/**
 * Why the server closed a Host Console or Board connection, sent just before it disconnects:
 * a newer tab took over, or the connection came from another device than the laptop.
 */
export interface DisplayClosed {
  reason: 'takenOver' | 'notLoopback';
}

/** Socket.IO event names. */
export const COMMAND_EVENT = 'command';
export const SNAPSHOT_EVENT = 'snapshot';
export const DISPLAY_CLOSED_EVENT = 'displayClosed';
/**
 * Sent to each Player Controller of a Player the Host removed, just before its next snapshot,
 * which has no Player: the phone says so, then offers the join screen.
 */
export const PLAYER_REMOVED_EVENT = 'playerRemoved';
/**
 * Sent to a Player Controller that connects with a token the Session doesn't know, which no Host
 * removed: the server restarted or a New Session began since. A New Session also sends it to each
 * Controller connected under an old token. The phone says the Session ended and
 * offers the join screen.
 */
export const PLAYER_TOKEN_REJECTED_EVENT = 'playerTokenRejected';
/**
 * Sent to a Player Controller that connects with a token its Player gave up by rejoining under a
 * new one from another Controller (#52). The phone says so and offers the join screen.
 */
export const PLAYER_REJOINED_EVENT = 'playerRejoined';
