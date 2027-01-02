import { COMMAND_EVENT, type Command, type CommandAck, type DisplayAuth } from '@blindspot/shared';
import type { SessionSocket, SessionSocketFactory } from './session-socket';

/**
 * A SessionSocket a spec drives by hand: `emit` with a server event plays it
 * as if the server sent it, and every command the page sends lands in `sent`.
 * `emitWithAck` resolves with the ack the spec queued with `nextAck`.
 */
export class FakeSessionSocket implements SessionSocket {
  disconnected = false;
  readonly sent: Command[] = [];
  private readonly listeners = new Map<string, ((payload: never) => void)[]>();
  private readonly acks: (CommandAck | Error)[] = [];

  constructor(private readonly readAuth: () => DisplayAuth) {}

  /** The auth the socket would send if it connected now, as the real one reads it on each reconnect. */
  get auth(): DisplayAuth {
    return this.readAuth();
  }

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

  emitWithAck(event: typeof COMMAND_EVENT, command: Command): Promise<CommandAck> {
    this.emit(event, command);
    const ack = this.acks.shift() ?? { ok: true };
    return ack instanceof Error ? Promise.reject(ack) : Promise.resolve(ack);
  }

  /** Queues the ack the next `emitWithAck` resolves with. */
  nextAck(ack: CommandAck): void {
    this.acks.push(ack);
  }

  /** Makes the next `emitWithAck` reject, as when the connection drops before the server answers. */
  dropNextAck(): void {
    this.acks.push(new Error('socket has been disconnected'));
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
