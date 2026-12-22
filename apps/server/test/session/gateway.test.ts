import { COMMAND_EVENT, type CommandAck, DISPLAYS } from '@blindspot/shared';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTestServer, type TestServer } from '../support/test-server.js';

describe('the Session gateway', () => {
  let server: TestServer;

  beforeEach(async () => {
    server = await startTestServer();
  });

  afterEach(async () => {
    await server.close();
  });

  it.each(DISPLAYS)(
    'sends the %s display a snapshot of the Session in Setup on connect',
    async (display) => {
      const { snapshots } = await server.connect(display);

      expect(snapshots).toEqual([{ phase: 'setup', serverNow: server.clock.now() }]);
    },
  );

  it('refuses a connection that names no known display', async () => {
    const socket = io(server.baseUrl, { auth: { display: 'admin' }, transports: ['websocket'] });

    await new Promise<void>((resolve) => socket.on('disconnect', () => resolve()));

    expect(socket.connected).toBe(false);
    socket.close();
  });

  it('pushes every display the new phase after a command changes the Session', async () => {
    const host = await server.connect('host');
    const board = await server.connect('board');
    const player = await server.connect('play');
    server.clock.advance(5_000);
    const next = [host, board, player].map((display) => display.nextSnapshot());

    const ack: CommandAck = await host.socket.emitWithAck(COMMAND_EVENT, { type: 'startSession' });

    expect(ack).toEqual({ ok: true });
    expect(await Promise.all(next)).toEqual([
      { phase: 'joining', serverNow: server.clock.now() },
      { phase: 'joining', serverNow: server.clock.now() },
      { phase: 'joining', serverNow: server.clock.now() },
    ]);
  });

  it.each([
    ['an unknown command', { type: 'takeOverTheWorld' }],
    ['a command without a type', {}],
    ['a value that is not a command', 'startSession'],
  ])('rejects %s without changing the Session', async (_, command) => {
    const host = await server.connect('host');

    const ack: CommandAck = await host.socket.emitWithAck(COMMAND_EVENT, command);

    expect(ack).toMatchObject({ ok: false, error: expect.stringMatching(/^Invalid command/) });
    const board = await server.connect('board');
    expect(board.snapshots.map(({ phase }) => phase)).toEqual(['setup']);
    expect(host.snapshots).toHaveLength(1);
  });

  it('logs a command handler that throws and keeps serving', async () => {
    const host = await server.connect('host');
    vi.spyOn(server.clock, 'now').mockImplementationOnce(() => {
      throw new Error('clock broke');
    });

    const failed: CommandAck = await host.socket.emitWithAck(COMMAND_EVENT, {
      type: 'startSession',
    });

    expect(failed).toEqual({ ok: false, error: 'The server could not carry out this command.' });
    expect(server.logger.errors).toEqual([
      expect.stringContaining('The startSession command failed'),
    ]);
    expect(server.logger.errors[0]).toContain('clock broke');
    const retried: CommandAck = await host.socket.emitWithAck(COMMAND_EVENT, {
      type: 'startSession',
    });
    expect(retried).toEqual({ ok: true });
  });
});
