import {
  COMMAND_EVENT,
  type CommandAck,
  DISPLAYS,
  type Display,
  SNAPSHOT_EVENT,
} from '@blindspot/shared';
import { CommandSchema, DisplayAuthSchema } from '@blindspot/shared/server';
import { Inject, Logger } from '@nestjs/common';
import {
  MessageBody,
  type OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import * as v from 'valibot';
import { stackOf } from '../errors.js';
import { EffectRunner } from './effect-runner.js';
import { SessionStore } from './session.store.js';

/** Takes commands from the displays and pushes each one its role's snapshot after every change. */
@WebSocketGateway()
export class SessionGateway implements OnGatewayConnection {
  @WebSocketServer() private readonly server!: Server;
  private readonly logger = new Logger('Session');
  private readonly effects = new EffectRunner({ broadcast: () => this.broadcast() }, this.logger);

  constructor(@Inject(SessionStore) private readonly store: SessionStore) {}

  handleConnection(socket: Socket): void {
    try {
      const auth = v.safeParse(DisplayAuthSchema, socket.handshake.auth);
      if (!auth.success) {
        socket.disconnect(true);
        return;
      }
      const { display } = auth.output;
      void socket.join(display);
      socket.emit(SNAPSHOT_EVENT, this.store.snapshotFor(display));
    } catch (error) {
      this.logger.error('A display failed to connect', stackOf(error));
    }
  }

  @SubscribeMessage(COMMAND_EVENT)
  handleCommand(@MessageBody() body: unknown): CommandAck {
    const command = v.safeParse(CommandSchema, body);
    if (!command.success) {
      return { ok: false, error: `Invalid command: ${v.summarize(command.issues)}` };
    }
    try {
      this.effects.run(this.store.dispatch(command.output));
      return { ok: true };
    } catch (error) {
      this.logger.error(`The ${command.output.type} command failed`, stackOf(error));
      return { ok: false, error: 'The server could not carry out this command.' };
    }
  }

  private broadcast(): void {
    for (const display of DISPLAYS) this.emitSnapshot(display);
  }

  private emitSnapshot(display: Display): void {
    this.server.to(display).emit(SNAPSHOT_EVENT, this.store.snapshotFor(display));
  }
}
