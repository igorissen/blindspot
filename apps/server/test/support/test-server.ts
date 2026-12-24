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
import { FakeMusicSource } from '../../src/music/fake-music-source.js';
import { MUSIC_SOURCE } from '../../src/music/music-source.js';
import { SPOTIFY_FETCH } from '../../src/music/spotify/spotify-auth.js';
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
  /** The fake music source, unused when the app runs with Spotify. */
  music: FakeMusicSource;
  logger: RecordingLogger;
  baseUrl: string;
  /** Connects a real Socket.IO client as `display` and resolves once it has its first snapshot. */
  connect<D extends Display>(display: D, playerToken?: string): Promise<TestDisplay<D>>;
  close(): Promise<void>;
}

export interface TestDisplay<D extends Display> {
  socket: Socket;
  /** Every snapshot received so far, oldest first. */
  snapshots: SnapshotFor[D][];
  /**
   * The name of every other event received so far, oldest first: the server sends one on connect
   * before the first snapshot, so it is here once `connect` resolves.
   */
  events: string[];
  /** Resolves with the next snapshot this display receives. */
  nextSnapshot(): Promise<SnapshotFor[D]>;
  /** Resolves with the first snapshot, received so far or later, that `matches`. */
  snapshotWhere(matches: (snapshot: SnapshotFor[D]) => boolean): Promise<SnapshotFor[D]>;
}

export interface TestServerOptions {
  /** The music source the app runs with: the fake with its demo Playlists when left out. */
  music?: FakeMusicSource;
  /** Runs the app with the Spotify music source instead, in front of this fake `fetch`. */
  spotify?: { fetch: typeof fetch };
}

/** The Spotify app the test server signs in to. */
export const TEST_SPOTIFY = {
  clientId: 'test-client-id',
  redirectUri: 'http://127.0.0.1:8888/callback',
};

/** The join URL the test server shows on the Board. */
export const TEST_JOIN_URL = 'http://192.168.1.5:8888/play';

/** Boots the real Nest app on a random port with a fake Clock, which also schedules, and a fake music source (#24). */
export async function startTestServer({
  music = new FakeMusicSource(),
  spotify,
}: TestServerOptions = {}): Promise<TestServer> {
  const clientDir = await mkdtemp(join(tmpdir(), 'blindspot-client-'));
  const clock = new FakeClock();
  const logger = new RecordingLogger();
  const builder = Test.createTestingModule({
    imports: [
      AppModule.forRoot({
        clientDir,
        musicSource: spotify ? { kind: 'spotify', ...TEST_SPOTIFY } : { kind: 'fake' },
        joinUrl: TEST_JOIN_URL,
      }),
    ],
  })
    .overrideProvider(CLOCK)
    .useValue(clock);
  const moduleRef = await (
    spotify
      ? builder.overrideProvider(SPOTIFY_FETCH).useValue(spotify.fetch)
      : builder.overrideProvider(MUSIC_SOURCE).useValue(music)
  ).compile();
  const app = moduleRef.createNestApplication({ logger });
  // IPv4 on every interface, not Node's dual-stack `::`: on macOS a random port taken on `::` can
  // still be handed to another IPv4 socket, which then answers the tests' 127.0.0.1 connections.
  await app.listen(0, '0.0.0.0');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const sockets: Socket[] = [];

  return {
    app,
    clock,
    music,
    logger,
    baseUrl,
    async connect<D extends Display>(display: D, playerToken?: string) {
      const auth: DisplayAuth = { display, playerToken };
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
  const events: string[] = [];
  socket.onAny((event: string) => {
    if (event !== SNAPSHOT_EVENT) events.push(event);
  });
  let waiting: ((snapshot: SnapshotFor[D]) => void)[] = [];
  socket.on(SNAPSHOT_EVENT, (snapshot: SnapshotFor[D]) => {
    snapshots.push(snapshot);
    const resolvers = waiting;
    waiting = [];
    for (const resolve of resolvers) resolve(snapshot);
  });
  const nextSnapshot = () => new Promise<SnapshotFor[D]>((resolve) => waiting.push(resolve));
  return {
    socket,
    snapshots,
    events,
    nextSnapshot,
    async snapshotWhere(matches) {
      for (let checked = 0; ; checked++) {
        if (checked === snapshots.length) await nextSnapshot();
        if (matches(snapshots[checked])) return snapshots[checked];
      }
    },
  };
}
