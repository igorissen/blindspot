import {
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
  disconnect(): void;
}

export type SessionSocketFactory = (auth: DisplayAuth) => SessionSocket;

/** Opens the Socket.IO connection to the server that served the page. Specs swap in a fake. */
export const SESSION_SOCKET_FACTORY = new InjectionToken<SessionSocketFactory>(
  'SessionSocketFactory',
  { providedIn: 'root', factory: () => (auth) => io({ auth }) },
);

/**
 * Connects the calling page to the Session as `display` and returns the latest
 * snapshot for its role, or `undefined` until the first one arrives. The
 * connection closes with the page.
 */
export function injectSnapshot<D extends Display>(display: D): Signal<SnapshotFor[D] | undefined> {
  const socket = inject(SESSION_SOCKET_FACTORY)({ display });
  const snapshot = signal<SnapshotFor[D] | undefined>(undefined);
  socket.on(SNAPSHOT_EVENT, (next: SnapshotFor[D]) => snapshot.set(next));
  inject(DestroyRef).onDestroy(() => socket.disconnect());
  return snapshot.asReadonly();
}
