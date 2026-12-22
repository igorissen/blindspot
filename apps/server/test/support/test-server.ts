import type { Display, DisplayAuth, SnapshotFor } from '@blindspot/shared';
import { SNAPSHOT_EVENT } from '@blindspot/shared';
import type { INestApplication, LoggerService } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { AppModule } from '../../src/app.module.js';
import { CLOCK } from '../../src/session/clock.js';
import { FakeClock } from './fake-clock.js';

/** Collects what the app logs, so tests can check errors were reported. */
export class RecordingLogger implements LoggerService {
  readonly errors: string[] = [];
  log() {}
  warn() {}
  error(...parts: unknown[]) {
    this.errors.push(parts.map(String).join(' '));
  }
}

export interface TestServer {
  app: INestApplication;
  clock: FakeClock;
  logger: RecordingLogger;
  baseUrl: string;
  /** Connects a real Socket.IO client as `display` and resolves once it has its first snapshot. */
  connect<D extends Display>(display: D): Promise<TestDisplay<D>>;
  close(): Promise<void>;
}

export interface TestDisplay<D extends Display> {
  socket: Socket;
  /** Every snapshot received so far, oldest first. */
  snapshots: SnapshotFor[D][];
  /** Resolves with the next snapshot this display receives. */
  nextSnapshot(): Promise<SnapshotFor[D]>;
}

/** Boots the real Nest app on a random port with a fake Clock, which also schedules (#24). */
export async function startTestServer(): Promise<TestServer> {
  const clientDir = await mkdtemp(join(tmpdir(), 'blindspot-client-'));
  const clock = new FakeClock();
  const logger = new RecordingLogger();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot({ clientDir })] })
    .overrideProvider(CLOCK)
    .useValue(clock)
    .compile();
  const app = moduleRef.createNestApplication({ logger });
  await app.listen(0);
  const { port } = app.getHttpServer().address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const sockets: Socket[] = [];

  return {
    app,
    clock,
    logger,
    baseUrl,
    async connect<D extends Display>(display: D) {
      const auth: DisplayAuth = { display };
      const socket = io(baseUrl, { auth, transports: ['websocket'], forceNew: true });
      sockets.push(socket);
      const testDisplay = recordSnapshots<D>(socket);
      await testDisplay.nextSnapshot();
      return testDisplay;
    },
    async close() {
      for (const socket of sockets) socket.disconnect();
      await app.close();
      await rm(clientDir, { recursive: true, force: true });
    },
  };
}

function recordSnapshots<D extends Display>(socket: Socket): TestDisplay<D> {
  const snapshots: SnapshotFor[D][] = [];
  let waiting: ((snapshot: SnapshotFor[D]) => void)[] = [];
  socket.on(SNAPSHOT_EVENT, (snapshot: SnapshotFor[D]) => {
    snapshots.push(snapshot);
    const resolvers = waiting;
    waiting = [];
    for (const resolve of resolvers) resolve(snapshot);
  });
  return {
    socket,
    snapshots,
    nextSnapshot: () => new Promise((resolve) => waiting.push(resolve)),
  };
}
