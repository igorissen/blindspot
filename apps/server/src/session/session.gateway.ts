import {
  COMMAND_EVENT,
  type Command,
  type CommandAck,
  DISPLAY_CLOSED_EVENT,
  DISPLAY_NAMES,
  type Display,
  type DisplayClosed,
  type DraftCommand,
  type GuessCommand,
  isLaptopDisplay,
  LAPTOP_DISPLAYS,
  type LaptopDisplay,
  MAX_PLAYERS,
  NICKNAME_LIMITS,
  PLAYER_REJOINED_EVENT,
  PLAYER_REMOVED_EVENT,
  PLAYER_TOKEN_REJECTED_EVENT,
  type PlayerToken,
  SNAPSHOT_EVENT,
  type SnapshotFor,
} from '@blindspot/shared';
import { COMMAND_SENDERS, CommandSchema, DisplayAuthSchema } from '@blindspot/shared/server';
import { randomUUID } from 'node:crypto';
import { Inject, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import * as v from 'valibot';
import { stackOf } from '../errors.js';
import {
  MUSIC_SOURCE,
  type MusicSource,
  MusicSourceError,
  MusicStoppedError,
} from '../music/music-source.js';
import { CLOCK, type Clock } from './clock.js';
import type { JoinCommand, Refusal, Revocation, SessionCommand } from './core/session.js';
import { EffectRunner } from './effect-runner.js';
import { isLoopback } from './loopback.js';
import { SessionStore } from './session.store.js';

/** Takes commands from the displays and pushes each one its role's snapshot after every change. */
@WebSocketGateway()
export class SessionGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() private readonly server!: Server;
  private readonly logger = new Logger('Session');
  /** The one connected Host Console and the one connected Board: a new connection takes over. */
  private readonly laptopSockets = new Map<LaptopDisplay, Socket>();
  /** Every connected Player Controller, by socket, with the token it joined or reconnected under. */
  private readonly playSockets = new Map<Socket, PlayerToken | undefined>();
  /** The sockets holding each Player token open: a Player is online while at least one holds it. */
  private readonly tokenSockets = new Map<PlayerToken, Set<Socket>>();
  /** Cancels the Round timeout scheduled last: only one Round runs at a time. */
  private cancelTimeout: (() => void) | undefined;
  /** Cancels the playback timeout scheduled last: only the track asked for last can still start. */
  private cancelPlaybackTimeout: (() => void) | undefined;
  private readonly effects = new EffectRunner(
    {
      broadcast: () => this.broadcast(),
      pushToPlayer: ({ token }) => this.pushToPlayer(token),
      revokePlayerTokens: () => this.revokePlayerTokens(),
      revokePlayerToken: ({ token }) => this.revokePlayerToken(token),
      listPlaylists: () =>
        this.reportBack(
          this.music.listPlaylists().then(
            (playlists) => ({ type: 'playlistsListed', playlists }),
            (error: unknown) => ({
              type: 'playlistsListFailed',
              error: this.hostMessage(
                error,
                'The music source failed to list the Playlists',
                'Could not list your Playlists.',
              ),
            }),
          ),
        ),
      loadPlaylist: ({ reference }) =>
        this.reportBack(
          this.music.loadPlaylist(reference).then(
            (playlist) => ({ type: 'playlistLoaded', reference, playlist }),
            (error: unknown) => ({
              type: 'playlistLoadFailed',
              reference,
              error: this.hostMessage(
                error,
                `The music source failed to load Playlist ${reference}`,
                'Could not load this Playlist.',
              ),
            }),
          ),
        ),
      playTrack: ({ round, trackId, offsetMs }) =>
        this.reportBack(
          this.music.play(trackId, offsetMs).then(
            () => undefined,
            (error: unknown) => {
              this.logger.error(`The music source failed to play track ${trackId}`, stackOf(error));
              return musicStoppedOr(error, { type: 'trackFailed', round, trackId });
            },
          ),
        ),
      pauseAudio: () =>
        this.reportBack(
          this.music.pause().then(
            () => undefined,
            (error: unknown) => {
              this.logger.error('The music source failed to pause', stackOf(error));
              return musicStoppedOr(error, undefined);
            },
          ),
        ),
      reconnectMusicSource: ({ stop }) =>
        this.reportBack(
          this.music.reconnect().then(
            () => ({ type: 'musicReconnected', stop }),
            (error: unknown) => {
              this.logger.error('The music source failed to reconnect', stackOf(error));
              const reason =
                error instanceof MusicStoppedError
                  ? error.message
                  : 'Could not reconnect the music.';
              return { type: 'musicReconnectFailed', stop, reason };
            },
          ),
        ),
      scheduleTimeout: ({ round, delayMs }) => {
        this.cancelTimeout?.();
        this.cancelTimeout = this.clock.schedule(delayMs, () => {
          this.cancelTimeout = undefined;
          try {
            this.dispatch({ type: 'roundTimedOut', round });
          } catch (error) {
            this.logger.error(`The timeout of Round ${round} failed`, stackOf(error));
          }
        });
      },
      schedulePlaybackTimeout: ({ round, trackId, delayMs }) => {
        this.cancelPlaybackTimeout?.();
        this.cancelPlaybackTimeout = this.clock.schedule(delayMs, () => {
          this.cancelPlaybackTimeout = undefined;
          try {
            this.dispatch({ type: 'playbackTimedOut', round, trackId });
          } catch (error) {
            this.logger.error(`The playback timeout of track ${trackId} failed`, stackOf(error));
          }
        });
      },
      // Never cancelled: the core checks again who it waits for at that time, so an outdated one changes nothing.
      scheduleDisconnectGrace: ({ token, delayMs }) => {
        this.clock.schedule(delayMs, () => {
          try {
            this.dispatch({ type: 'disconnectGraceEnded', token });
          } catch (error) {
            this.logger.error('The end of a disconnect grace period failed', stackOf(error));
          }
        });
      },
    },
    this.logger,
  );

  constructor(
    @Inject(SessionStore) private readonly store: SessionStore,
    @Inject(MUSIC_SOURCE) private readonly music: MusicSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  handleConnection(socket: Socket): void {
    try {
      const auth = v.safeParse(DisplayAuthSchema, socket.handshake.auth);
      if (!auth.success) {
        socket.disconnect(true);
        return;
      }
      const { display, playerToken } = auth.output;
      if (isLaptopDisplay(display) && !this.admitLaptopDisplay(display, socket)) return;
      (socket.data as ConnectedDisplay).display = display;
      if (display === 'play') {
        // Only a token the Session knows is held open: a stale one (from before a restart)
        // leaves the Controller free to join again.
        const token = playerToken && this.store.hasPlayer(playerToken) ? playerToken : undefined;
        this.playSockets.set(socket, token);
        // A Player removed while their Controller was offline, or who rejoined from another
        // Controller since, is told now; any other unknown token is from a Session that has ended,
        // by a restart or a New Session.
        if (playerToken && !token) socket.emit(this.unknownTokenEvent(playerToken));
        // addTokenSocket broadcasts when the first socket for the token connects,
        // which already sends this socket its snapshot. Otherwise, send it directly.
        const broadcasted = token ? this.addTokenSocket(token, socket) : false;
        if (!broadcasted) socket.emit(SNAPSHOT_EVENT, this.snapshotFor(display, token));
        return;
      }
      void socket.join(display);
      socket.emit(SNAPSHOT_EVENT, this.snapshotFor(display));
    } catch (error) {
      this.logger.error('A display failed to connect', stackOf(error));
    }
  }

  /** What a Player Controller is told when it connects with a token the Session no longer knows. */
  private unknownTokenEvent(token: PlayerToken): string {
    const revocation = this.store.revocationOf(token);
    return revocation ? REVOCATION_EVENTS[revocation] : PLAYER_TOKEN_REJECTED_EVENT;
  }

  handleDisconnect(socket: Socket): void {
    for (const [display, current] of this.laptopSockets) {
      if (current === socket) this.laptopSockets.delete(display);
    }
    if (this.playSockets.has(socket)) {
      const token = this.playSockets.get(socket);
      this.playSockets.delete(socket);
      if (token) this.removeTokenSocket(token, socket);
    }
  }

  /**
   * Tracks a socket holding `token` open, and reports the Player online when the first one
   * connects. Returns whether a broadcast went out (which reaches the new socket too).
   */
  private addTokenSocket(token: PlayerToken, socket: Socket): boolean {
    const sockets = this.tokenSockets.get(token) ?? new Set<Socket>();
    const wasEmpty = sockets.size === 0;
    sockets.add(socket);
    this.tokenSockets.set(token, sockets);
    if (!wasEmpty) return false;
    this.dispatch({ type: 'playerConnected', token });
    return true;
  }

  /** Releases a socket from `token`, and reports the Player offline when the last one lets go. */
  private removeTokenSocket(token: PlayerToken, socket: Socket): void {
    const sockets = this.tokenSockets.get(token);
    if (!sockets) return;
    sockets.delete(socket);
    if (sockets.size === 0) {
      this.tokenSockets.delete(token);
      this.dispatch({ type: 'playerDisconnected', token });
    }
  }

  /**
   * Makes `socket` the one Host Console or Board, closing the tab it replaces.
   * Refuses it, and returns false, unless it comes from the laptop itself (ADR 0003).
   */
  private admitLaptopDisplay(display: LaptopDisplay, socket: Socket): boolean {
    if (!isLoopback(socket.handshake.address)) {
      closeDisplay(socket, { reason: 'notLoopback' });
      return false;
    }
    const replaced = this.laptopSockets.get(display);
    this.laptopSockets.set(display, socket);
    if (replaced) closeDisplay(replaced, { reason: 'takenOver' });
    return true;
  }

  @SubscribeMessage(COMMAND_EVENT)
  handleCommand(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown): CommandAck {
    // The command is validated before its sender is checked: only a valid `type` names a sender.
    const command = v.safeParse(CommandSchema, body);
    if (!command.success) {
      return { ok: false, error: `Invalid command: ${v.summarize(command.issues)}` };
    }
    const { type } = command.output;
    const sender = COMMAND_SENDERS[type];
    if (!this.isCurrent(socket, sender)) {
      return { ok: false, error: `Only the ${DISPLAY_NAMES[sender]} can send ${type}.` };
    }
    try {
      if (command.output.type === 'joinSession' || command.output.type === 'rejoinSession') {
        return this.handleJoinOrRejoin(socket, command.output);
      }
      if (isFieldCommand(command.output)) {
        return this.handleGuess(socket, command.output);
      }
      const refusal = this.dispatch(command.output);
      return refusal ? { ok: false, error: refusalMessage(refusal) } : { ok: true };
    } catch (error) {
      this.logger.error(`The ${command.output.type} command failed`, stackOf(error));
      return { ok: false, error: 'The server could not carry out this command.' };
    }
  }

  /**
   * Joins the Player Controller behind `socket` with `nickname`, or rejoins it as the offline Player
   * who holds it. The gateway generates the token (the core stays pure), then words any refusal the
   * core returns into a message; a join refused because an offline Player holds the Nickname names
   * them, so the Controller can offer *Rejoin as …?*.
   *
   * A socket that already holds a token is refused before the core sees the command: which
   * socket holds which token is the gateway's bookkeeping, and the core knows no sockets.
   */
  private handleJoinOrRejoin(socket: Socket, { type, nickname }: JoinCommand): CommandAck {
    if (this.playSockets.get(socket)) {
      return { ok: false, error: 'This Controller already joined.' };
    }
    const token = randomUUID();
    const { effects, refusal, rejoinAs } = this.store.dispatch({ type, nickname, token });
    if (refusal) {
      return {
        ok: false,
        error: refusalMessage(refusal),
        ...(rejoinAs !== undefined && { rejoinAs }),
      };
    }
    this.playSockets.set(socket, token);
    // The join or rejoin already put the Player online; just track the socket for disconnect.
    this.tokenSockets.set(token, new Set([socket]));
    this.effects.run(effects);
    return { ok: true };
  }

  /**
   * Drafts, sends or passes a Guess for the Player whose token `socket` holds: the core decides whether
   * the field is open, and the Player is named by the token, never by anything the phone sends.
   */
  private handleGuess(socket: Socket, command: FieldCommand): CommandAck {
    const token = this.playSockets.get(socket);
    if (!token) return { ok: false, error: refusalMessage('notJoined') };
    const refusal = this.dispatch({ ...command, token });
    return refusal ? { ok: false, error: refusalMessage(refusal) } : { ok: true };
  }

  /** Whether `socket` connected as `display` and, for the Host Console or Board, is the tab that took over last. */
  private isCurrent(socket: Socket, display: Display): boolean {
    if ((socket.data as Partial<ConnectedDisplay>).display !== display) return false;
    return !isLaptopDisplay(display) || this.laptopSockets.get(display) === socket;
  }

  /** Applies a command from a display or an adapter, then carries out its effects. Returns why the core refused it, if it did. */
  private dispatch(command: SessionCommand): Refusal | undefined {
    const { effects, refusal } = this.store.dispatch(command);
    this.effects.run(effects);
    return refusal;
  }

  /**
   * Feeds the core the command an adapter reports once its work is done, if it has one to report.
   * A failure is logged, never left unhandled.
   */
  private reportBack(command: Promise<SessionCommand | undefined>): void {
    command
      .then((settled) => settled && this.dispatch(settled))
      .catch((error: unknown) => this.logger.error('An adapter report failed', stackOf(error)));
  }

  /**
   * What the Host Console shows for a music source failure: the source's own
   * message for a `MusicSourceError`, which the Host can act on; otherwise
   * `fallback`, with the error logged under `logMessage`.
   */
  private hostMessage(error: unknown, logMessage: string, fallback: string): string {
    if (error instanceof MusicSourceError) return error.message;
    this.logger.error(logMessage, stackOf(error));
    return fallback;
  }

  /** The Host Console and the Board share one snapshot per room; each Player Controller gets its own. */
  private broadcast(): void {
    for (const display of LAPTOP_DISPLAYS) this.emitSnapshot(display);
    for (const [socket, token] of this.playSockets) {
      socket.emit(SNAPSHOT_EVENT, this.snapshotFor('play', token));
    }
  }

  /**
   * Lets go of every token the Player Controllers hold and tells each Controller that held one its
   * Session ended: the Session no longer knows them, so each Controller stays connected with no
   * Player, free to join again. Each socket's disconnect then reports nothing, since it holds no token.
   */
  private revokePlayerTokens(): void {
    for (const [socket, token] of this.playSockets) {
      if (token) socket.emit(PLAYER_TOKEN_REJECTED_EVENT);
      this.playSockets.set(socket, undefined);
    }
    this.tokenSockets.clear();
  }

  /**
   * Lets go of the Player Controllers holding `token` and tells each its Player was removed: they
   * stay connected with no Player, free to join again, and their disconnect then reports nothing.
   */
  private revokePlayerToken(token: PlayerToken): void {
    for (const socket of this.tokenSockets.get(token) ?? []) {
      this.playSockets.set(socket, undefined);
      socket.emit(PLAYER_REMOVED_EVENT);
    }
    this.tokenSockets.delete(token);
  }

  /** Sends the Player behind `token` their snapshot, on every Controller holding it open. */
  private pushToPlayer(token: PlayerToken): void {
    const snapshot = this.snapshotFor('play', token);
    for (const socket of this.tokenSockets.get(token) ?? []) socket.emit(SNAPSHOT_EVENT, snapshot);
  }

  private snapshotFor<D extends Display>(display: D, playerToken?: PlayerToken): SnapshotFor[D] {
    const music = { signIn: this.music.signIn(), themeTracks: this.music.themeTracks };
    return this.store.snapshotFor(display, music, playerToken);
  }

  private emitSnapshot(display: LaptopDisplay): void {
    this.server.to(display).emit(SNAPSHOT_EVENT, this.snapshotFor(display));
  }
}

/** What the gateway keeps on a socket once its display is admitted. */
interface ConnectedDisplay {
  display: Display;
}

/** The event a Player Controller is told on connecting with a token the Session revoked, by why. */
const REVOCATION_EVENTS: Readonly<Record<Revocation, string>> = {
  removed: PLAYER_REMOVED_EVENT,
  rejoined: PLAYER_REJOINED_EVENT,
};

/** A Player Controller command on one Guess field, which the gateway names the Player of by token. */
type FieldCommand = GuessCommand | DraftCommand;

/** Every `FieldCommand` type: a command added to `FieldCommand` without its type here fails to compile. */
const FIELD_COMMAND_TYPES: Readonly<Record<FieldCommand['type'], true>> = {
  draftGuess: true,
  sendGuess: true,
  passGuess: true,
};

function isFieldCommand(command: Command): command is FieldCommand {
  return command.type in FIELD_COMMAND_TYPES;
}

/**
 * What an adapter reports for a failed music source call: the music stopped for a failure of the
 * source itself, with its message for the Host, otherwise `fallback`.
 */
function musicStoppedOr<Fallback extends SessionCommand | undefined>(
  error: unknown,
  fallback: Fallback,
): SessionCommand | Fallback {
  return error instanceof MusicStoppedError
    ? { type: 'musicStopped', reason: error.message }
    : fallback;
}

/** The message a refused command shows its display, worded for a person to read. */
function refusalMessage(reason: Refusal): string {
  switch (reason) {
    case 'noPlayers':
      return 'Wait for at least one Player to join before the first Round.';
    case 'noTracksLeft':
      return 'Every track of the Playlist has played or been skipped.';
    case 'musicStopped':
      return 'The music stopped: sign in again or reconnect before the next Round.';
    case 'setup':
      return 'The Session is not open yet.';
    case 'ended':
      return 'This Session has ended.';
    case 'full':
      return `This Session is full: it has ${MAX_PLAYERS} Players.`;
    case 'taken':
      return 'That Nickname is taken.';
    case 'rejoinable':
      return 'That Nickname belongs to a Player who is offline.';
    case 'invalid':
      return `Nicknames are ${NICKNAME_LIMITS.min}–${NICKNAME_LIMITS.max} characters.`;
    case 'guessingClosed':
      return 'Guessing is closed: it opens with the track and ends at the Reveal.';
    case 'notJoined':
      return 'Join the Session before you guess.';
    case 'notInRound':
      return 'You joined during this Round: you play from the next one.';
    case 'locked':
      return 'You already sent or passed this field.';
  }
}

/** Tells a display why it is being closed, then disconnects it, so it does not reconnect on its own. */
function closeDisplay(socket: Socket, closed: DisplayClosed): void {
  socket.emit(DISPLAY_CLOSED_EVENT, closed);
  socket.disconnect(true);
}
