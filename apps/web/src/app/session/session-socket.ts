import {
  COMMAND_EVENT,
  type Command,
  type CommandAck,
  DISPLAY_CLOSED_EVENT,
  DISPLAY_NAMES,
  type DisplayAuth,
  type Display,
  type DisplayClosed,
  isLaptopDisplay,
  type LaptopDisplay,
  PLAYER_REJOINED_EVENT,
  PLAYER_REMOVED_EVENT,
  PLAYER_TOKEN_REJECTED_EVENT,
  SNAPSHOT_EVENT,
  type SnapshotFor,
} from '@blindspot/shared';
import { DestroyRef, InjectionToken, type Signal, inject, signal } from '@angular/core';
import { io } from 'socket.io-client';

/** The localStorage key a Player Controller keeps its server-issued token under. */
export const PLAYER_TOKEN_KEY = 'blindspot.playerToken';

/** The part of a Socket.IO client socket the displays use. */
export interface SessionSocket {
  on(event: typeof SNAPSHOT_EVENT, listener: (snapshot: never) => void): void;
  on(event: typeof DISPLAY_CLOSED_EVENT, listener: (closed: DisplayClosed) => void): void;
  on(event: typeof PLAYER_REMOVED_EVENT, listener: () => void): void;
  on(event: typeof PLAYER_TOKEN_REJECTED_EVENT, listener: () => void): void;
  on(event: typeof PLAYER_REJOINED_EVENT, listener: () => void): void;
  emit(event: typeof COMMAND_EVENT, command: Command): void;
  emitWithAck(event: typeof COMMAND_EVENT, command: Command): Promise<CommandAck>;
  disconnect(): void;
}

/**
 * Opens a connection that reads its auth from `auth` each time it connects, so a Player Controller
 * that reconnects after a phone lock or a server restart sends the token it holds by then.
 */
export type SessionSocketFactory = (auth: () => DisplayAuth) => SessionSocket;

/** Opens the Socket.IO connection to the server that served the page. Specs swap in a fake. */
export const SESSION_SOCKET_FACTORY = new InjectionToken<SessionSocketFactory>(
  'SessionSocketFactory',
  {
    providedIn: 'root',
    factory: () => (auth) => {
      const socket = io({ auth: (send) => send(auth()) });
      const sessionSocket: SessionSocket = {
        on: (event, listener) => {
          socket.on(event, listener as (...args: unknown[]) => void);
        },
        emit: (event, command) => socket.emit(event, command),
        emitWithAck: (event, command) => socket.emitWithAck(event, command) as Promise<CommandAck>,
        disconnect: () => socket.disconnect(),
      };
      return sessionSocket;
    },
  },
);

export interface SessionConnection<D extends Display> {
  /** The latest snapshot for the display's role, or `undefined` until the first one arrives. */
  snapshot: Signal<SnapshotFor[D] | undefined>;
  /** Sends a command to the Session. The server answers with a new snapshot if it changed anything. */
  send(command: Command): void;
  /** Sends a command and resolves with the server's acknowledgement. */
  sendWithAck(command: Command): Promise<CommandAck>;
  /**
   * What the page shows instead of the Session once the server has closed this Host Console or Board,
   * or `undefined` while it is open. A closed display does not reconnect on its own.
   */
  closedMessage: Signal<string | undefined>;
  /** Calls `listener` each time the Host removes the Player this Player Controller belongs to. */
  onPlayerRemoved(listener: () => void): void;
  /**
   * Calls `listener` when the server no longer knows the token this Player Controller reconnected
   * with: the Session it joined has ended, by a server restart or a New Session.
   */
  onPlayerTokenRejected(listener: () => void): void;
  /**
   * Calls `listener` when the token this Player Controller reconnected with was given up: its Player
   * rejoined under a new one from another Controller.
   */
  onPlayerRejoined(listener: () => void): void;
}

function closedMessage(display: LaptopDisplay, { reason }: DisplayClosed): string {
  if (reason === 'takenOver') return 'Opened in another tab';
  return `The ${DISPLAY_NAMES[display]} opens only on the laptop running Blindspot, at 127.0.0.1.`;
}

/** The auth a display connects with: its role, and a Player Controller's stored token. */
function authFor(display: Display): DisplayAuth {
  if (display !== 'play') return { display };
  const playerToken = localStorage.getItem(PLAYER_TOKEN_KEY) ?? undefined;
  return { display, playerToken };
}

/** Connects the calling page to the Session as `display`. The connection closes with the page. */
export function injectSession<D extends Display>(display: D): SessionConnection<D> {
  const socket = inject(SESSION_SOCKET_FACTORY)(() => authFor(display));
  const snapshot = signal<SnapshotFor[D] | undefined>(undefined);
  const closed = signal<string | undefined>(undefined);
  socket.on(SNAPSHOT_EVENT, (next: SnapshotFor[D]) => snapshot.set(next));
  if (isLaptopDisplay(display)) {
    socket.on(DISPLAY_CLOSED_EVENT, (event) => closed.set(closedMessage(display, event)));
  }
  inject(DestroyRef).onDestroy(() => socket.disconnect());
  return {
    snapshot: snapshot.asReadonly(),
    send: (command) => socket.emit(COMMAND_EVENT, command),
    sendWithAck: (command) => socket.emitWithAck(COMMAND_EVENT, command),
    closedMessage: closed.asReadonly(),
    onPlayerRemoved: (listener) => socket.on(PLAYER_REMOVED_EVENT, listener),
    onPlayerTokenRejected: (listener) => socket.on(PLAYER_TOKEN_REJECTED_EVENT, listener),
    onPlayerRejoined: (listener) => socket.on(PLAYER_REJOINED_EVENT, listener),
  };
}

/** Connects the calling page to the Session as `display`, only to watch its snapshots. */
export function injectSnapshot<D extends Display>(display: D): Signal<SnapshotFor[D] | undefined> {
  return injectSession(display).snapshot;
}
