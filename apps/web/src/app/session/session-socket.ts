import {
  COMMAND_EVENT,
  type Command,
  type DisplayAuth,
  type Display,
  SNAPSHOT_EVENT,
  type SnapshotFor,
} from '@blindspot/shared';
import { DestroyRef, InjectionToken, type Signal, inject, signal } from '@angular/core';
import { io } from 'socket.io-client';

/** The part of a Socket.IO client socket the displays use. */
export interface SessionSocket {
  on(event: typeof SNAPSHOT_EVENT, listener: (snapshot: never) => void): void;
  emit(event: typeof COMMAND_EVENT, command: Command): void;
  disconnect(): void;
}

export type SessionSocketFactory = (auth: DisplayAuth) => SessionSocket;

/** Opens the Socket.IO connection to the server that served the page. Specs swap in a fake. */
export const SESSION_SOCKET_FACTORY = new InjectionToken<SessionSocketFactory>(
  'SessionSocketFactory',
  { providedIn: 'root', factory: () => (auth) => io({ auth }) },
);

export interface SessionConnection<D extends Display> {
  /** The latest snapshot for the display's role, or `undefined` until the first one arrives. */
  snapshot: Signal<SnapshotFor[D] | undefined>;
  /** Sends a command to the Session. The server answers with a new snapshot if it changed anything. */
  send(command: Command): void;
}

/** Connects the calling page to the Session as `display`. The connection closes with the page. */
export function injectSession<D extends Display>(display: D): SessionConnection<D> {
  const socket = inject(SESSION_SOCKET_FACTORY)({ display });
  const snapshot = signal<SnapshotFor[D] | undefined>(undefined);
  socket.on(SNAPSHOT_EVENT, (next: SnapshotFor[D]) => snapshot.set(next));
  inject(DestroyRef).onDestroy(() => socket.disconnect());
  return {
    snapshot: snapshot.asReadonly(),
    send: (command) => socket.emit(COMMAND_EVENT, command),
  };
}

/** Connects the calling page to the Session as `display`, only to watch its snapshots. */
export function injectSnapshot<D extends Display>(display: D): Signal<SnapshotFor[D] | undefined> {
  return injectSession(display).snapshot;
}
