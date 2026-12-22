import {
  COMMAND_EVENT,
  type CommandAck,
  DISPLAY_CLOSED_EVENT,
  DISPLAY_NAMES,
  type Display,
  type DisplayClosed,
  isLaptopDisplay,
  type LaptopDisplay,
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
import { MUSIC_SOURCE, type MusicSource, MusicSourceError } from '../music/music-source.js';
import type { JoinRefusal, SessionCommand } from './core/session.js';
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
  private readonly playSockets = new Map<Socket, string | undefined>();
  /** The sockets holding each Player token open: a Player is online while at least one holds it. */
  private readonly tokenSockets = new Map<string, Set<Socket>>();
  private readonly effects = new EffectRunner(
    {
      broadcast: () => this.broadcast(),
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
      // The gateway answers a refused join inline in handleCommand; there is nothing to carry out.
      joinRefused: () => {},
    },
    this.logger,
  );

  constructor(
    @Inject(SessionStore) private readonly store: SessionStore,
    @Inject(MUSIC_SOURCE) private readonly music: MusicSource,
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
        const token = playerToken && this.store.hasPlayer(playerToken) ? playerToken : undefined;
        this.playSockets.set(socket, token);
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
  private addTokenSocket(token: string, socket: Socket): boolean {
    const sockets = this.tokenSockets.get(token) ?? new Set<Socket>();
    const wasEmpty = sockets.size === 0;
    sockets.add(socket);
    this.tokenSockets.set(token, sockets);
    if (!wasEmpty) return false;
    this.dispatch({ type: 'playerConnected', token });
    return true;
  }

  /** Releases a socket from `token`, and reports the Player offline when the last one lets go. */
  private removeTokenSocket(token: string, socket: Socket): void {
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
      if (command.output.type === 'joinSession') {
        return this.handleJoin(socket, command.output.nickname);
      }
      this.dispatch(command.output);
      return { ok: true };
    } catch (error) {
      this.logger.error(`The ${command.output.type} command failed`, stackOf(error));
      return { ok: false, error: 'The server could not carry out this command.' };
    }
  }

  /**
   * Joins the Player Controller behind `socket` with `nickname`. The gateway generates the
   * token (the core stays pure), then words any refusal the core returns into a message.
   * A Controller that already joined is refused: one socket holds one Player.
   */
  private handleJoin(socket: Socket, nickname: string): CommandAck {
    if (this.playSockets.get(socket)) {
      return { ok: false, error: 'This Controller already joined.' };
    }
    const token = randomUUID();
    const effects = this.store.dispatch({ type: 'joinSession', nickname, token, online: true });
    const refusal = effects.find(
      (effect): effect is { type: 'joinRefused'; reason: JoinRefusal } =>
        effect.type === 'joinRefused',
    );
    if (refusal) {
      this.effects.run(effects);
      return { ok: false, error: joinRefusalMessage(refusal.reason) };
    }
    this.playSockets.set(socket, token);
    // The join already added the Player online; just track the socket for disconnect.
    this.tokenSockets.set(token, new Set([socket]));
    this.effects.run(effects);
    return { ok: true };
  }

  /** Whether `socket` connected as `display` and, for the Host Console or Board, is the tab that took over last. */
  private isCurrent(socket: Socket, display: Display): boolean {
    if ((socket.data as Partial<ConnectedDisplay>).display !== display) return false;
    return !isLaptopDisplay(display) || this.laptopSockets.get(display) === socket;
  }

  /** Applies a command from a display or an adapter, then carries out its effects. */
  private dispatch(command: SessionCommand): void {
    this.effects.run(this.store.dispatch(command));
  }

  /** Feeds the core the command an adapter reports once its work is done. A failure is logged, never left unhandled. */
  private reportBack(command: Promise<SessionCommand>): void {
    command
      .then((settled) => this.dispatch(settled))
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

  private broadcast(): void {
    this.emitSnapshot('host');
    this.emitSnapshot('board');
    for (const [socket, token] of this.playSockets) {
      socket.emit(SNAPSHOT_EVENT, this.snapshotFor('play', token));
    }
  }

  private snapshotFor<D extends Display>(display: D, playerToken?: string): SnapshotFor[D] {
    return this.store.snapshotFor(display, this.music.signIn(), playerToken);
  }

  private emitSnapshot(display: 'host' | 'board'): void {
    this.server.to(display).emit(SNAPSHOT_EVENT, this.snapshotFor(display));
  }
}

/** What the gateway keeps on a socket once its display is admitted. */
interface ConnectedDisplay {
  display: Display;
}

/** The message a refused join shows the Player, worded for a person to read. */
function joinRefusalMessage(reason: JoinRefusal): string {
  switch (reason) {
    case 'setup':
      return 'The game is not open yet.';
    case 'full':
      return 'This game is full.';
    case 'taken':
      return 'That nickname is taken.';
    case 'invalid':
      return 'Nicknames are 1–16 characters.';
  }
}

/** Tells a display why it is being closed, then disconnects it, so it does not reconnect on its own. */
function closeDisplay(socket: Socket, closed: DisplayClosed): void {
  socket.emit(DISPLAY_CLOSED_EVENT, closed);
  socket.disconnect(true);
}
