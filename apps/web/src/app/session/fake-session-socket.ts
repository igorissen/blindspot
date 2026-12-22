import { COMMAND_EVENT, type Command, type DisplayAuth } from '@blindspot/shared';
import type { SessionSocket, SessionSocketFactory } from './session-socket';

/**
 * A SessionSocket a spec drives by hand: `emit` with a server event plays it
 * as if the server sent it, and every command the page sends lands in `sent`.
 */
export class FakeSessionSocket implements SessionSocket {
  disconnected = false;
  readonly sent: Command[] = [];
  private readonly listeners = new Map<string, ((payload: never) => void)[]>();

  constructor(readonly auth: DisplayAuth) {}

  on(event: string, listener: (payload: never) => void): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  emit(event: string, payload: unknown): void {
    if (event === COMMAND_EVENT) {
      this.sent.push(payload as Command);
      return;
    }
    for (const listener of this.listeners.get(event) ?? []) listener(payload as never);
  }
}

/** A factory that keeps every socket it opens, so a spec can reach the one a page opened. */
export function fakeSessionSockets(): {
  factory: SessionSocketFactory;
  opened: FakeSessionSocket[];
} {
  const opened: FakeSessionSocket[] = [];
  return {
    opened,
    factory: (auth) => {
      const socket = new FakeSessionSocket(auth);
      opened.push(socket);
      return socket;
    },
  };
}
