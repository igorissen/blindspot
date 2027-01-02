import {
  COMMAND_EVENT,
  type Command,
  type CommandAck,
  DISPLAY_CLOSED_EVENT,
  type Display,
  type DisplayClosed,
  type HostSnapshot,
  PLAYER_COLORS,
  PLAYER_REJOINED_EVENT,
  PLAYER_REMOVED_EVENT,
  PLAYER_TOKEN_REJECTED_EVENT,
  type RoundSettings,
  type SignIn,
} from '@blindspot/shared';
import { networkInterfaces } from 'node:os';
import { io, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeMusicSource } from '../../src/music/fake-music-source.js';
import { MusicSourceError, MusicStoppedError } from '../../src/music/music-source.js';
import {
  startTestServer,
  TEST_JOIN_URL,
  type TestDisplay,
  type TestServer,
} from '../support/test-server.js';

/** Two playable tracks, an episode and an unplayable track. */
const music = () =>
  new FakeMusicSource([
    {
      id: 'party',
      name: 'Party',
      items: [
        { kind: 'track', id: 'p1', title: 'One', artists: ['A'] },
        { kind: 'episode', id: 'p2', title: 'A podcast' },
        { kind: 'track', id: 'p3', title: 'Three', artists: ['B'], playable: false },
        { kind: 'track', id: 'p4', title: 'Four', artists: ['C'] },
      ],
    },
    { id: 'chill', name: 'Chill', items: [{ kind: 'localFile', id: 'c1', title: 'Demo' }] },
  ]);

function send(display: TestDisplay<'host'>, command: Command): Promise<CommandAck> {
  return display.socket.emitWithAck(COMMAND_EVENT, command);
}

const loadedParty = (snapshot: HostSnapshot) => snapshot.playlist?.status === 'loaded';

/** Resolves with why the server closed `socket`, once it has disconnected it. */
function closedBy(socket: Socket): Promise<{ closed: DisplayClosed; reason: string }> {
  return new Promise((resolve) => {
    let closed: DisplayClosed;
    socket.on(DISPLAY_CLOSED_EVENT, (event: DisplayClosed) => (closed = event));
    socket.on('disconnect', (reason) => resolve({ closed, reason }));
  });
}

/** An address of this machine on its network, as a phone on the LAN would reach it. */
const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((address) => address?.family === 'IPv4' && !address.internal)?.address;

/** The server picks the Theme tracks from a random seed: any Spotify track id for each. */
const ANY_THEME_TRACKS = {
  lobby: expect.any(String),
  reveal: expect.any(String),
  results: expect.any(String),
};

describe('the Session gateway', () => {
  let server: TestServer;

  beforeEach(async () => {
    server = await startTestServer({ music: music() });
  });

  afterEach(async () => {
    await server.close();
  });

  /** Connects as `display` through the LAN address, as a phone would. */
  const connectFromLan = (display: Display) =>
    io(`http://${lanAddress}:${new URL(server.baseUrl).port}`, {
      auth: { display },
      transports: ['websocket'],
      forceNew: true,
    });

  it('sends the Host Console a snapshot of the Session in Setup on connect', async () => {
    const { snapshots } = await server.connect('host');

    expect(snapshots).toEqual([
      {
        phase: 'setup',
        serverNow: server.clock.now(),
        signIn: { status: 'notNeeded' },
        playlists: null,
        playlist: null,
        settings: { roundLengthSeconds: 30, startPosition: 'start', fixedOffsetSeconds: 30 },
        players: [],
        round: null,
        tracksLeft: 0,
        upNext: null,
        standings: null,
        failedTracks: [],
        playbackStopped: false,
        musicStop: null,
        themeTracks: ANY_THEME_TRACKS,
      },
    ]);
  });

  it('sends the Board a snapshot of the Session in Setup on connect', async () => {
    const { snapshots } = await server.connect('board');

    expect(snapshots).toEqual([
      {
        phase: 'setup',
        serverNow: server.clock.now(),
        joinUrl: TEST_JOIN_URL,
        players: [],
        round: null,
        race: null,
        counts: null,
        reveal: null,
        revealedGuesses: null,
        standings: null,
      },
    ]);
  });

  it('sends the Player Controller a snapshot of the Session in Setup on connect', async () => {
    const { snapshots } = await server.connect('play');

    expect(snapshots).toEqual([
      {
        phase: 'setup',
        serverNow: server.clock.now(),
        you: null,
        round: null,
        reveal: null,
        counts: null,
        yourGuesses: null,
        yourDrafts: null,
        revealedGuesses: null,
        yourStanding: null,
        yourRoundScore: null,
        tracksLeft: 0,
        winners: null,
      },
    ]);
  });

  it('refuses a connection that names no known display', async () => {
    const socket = io(server.baseUrl, { auth: { display: 'admin' }, transports: ['websocket'] });

    await new Promise<void>((resolve) => socket.on('disconnect', () => resolve()));

    expect(socket.connected).toBe(false);
    socket.close();
  });

  it.each(['host', 'board'] as const)(
    'lets a new %s connection take over: the old one is told so and closed',
    async (display) => {
      const old = await server.connect(display);
      const closed = closedBy(old.socket);

      const taker = await server.connect(display);

      expect(await closed).toEqual({
        closed: { reason: 'takenOver' },
        reason: 'io server disconnect',
      });
      expect(taker.socket.connected).toBe(true);
    },
  );

  it('sends snapshots only to the Board that took over', async () => {
    const host = await server.connect('host');
    const old = await server.connect('board');
    const taker = await server.connect('board');

    await send(host, { type: 'pickPlaylist', playlistId: 'party' });
    await host.snapshotWhere(loadedParty);
    await send(host, { type: 'startSession' });

    expect((await taker.snapshotWhere(({ phase }) => phase === 'joining')).phase).toBe('joining');
    expect(old.snapshots.map(({ phase }) => phase)).toEqual(['setup']);
  });

  it('keeps every Player Controller connected when another one connects', async () => {
    const first = await server.connect('play');

    await server.connect('play');

    expect(first.socket.connected).toBe(true);
  });

  it.skipIf(!lanAddress).each(['host', 'board'] as const)(
    'refuses a %s connection from an address other than the laptop itself',
    async (display) => {
      const socket = connectFromLan(display);

      expect(await closedBy(socket)).toEqual({
        closed: { reason: 'notLoopback' },
        reason: 'io server disconnect',
      });
      socket.close();
    },
  );

  it.skipIf(!lanAddress)(
    'keeps the Host Console connected when a display from the LAN is refused',
    async () => {
      const host = await server.connect('host');
      const socket = connectFromLan('host');

      await closedBy(socket);

      expect(host.socket.connected).toBe(true);
      socket.close();
    },
  );

  it.skipIf(!lanAddress)('lets a Player Controller connect from the LAN', async () => {
    const socket = connectFromLan('play');

    await new Promise((resolve) => socket.once('snapshot', resolve));

    expect(socket.connected).toBe(true);
    socket.close();
  });

  it.each(['board', 'play'] as const)(
    'refuses a Host command from the %s display without changing the Session',
    async (display) => {
      const host = await server.connect('host');
      await send(host, { type: 'pickPlaylist', playlistId: 'party' });
      await host.snapshotWhere(loadedParty);
      const sender = await server.connect(display);

      const ack: CommandAck = await sender.socket.emitWithAck(COMMAND_EVENT, {
        type: 'startSession',
      });

      expect(ack).toEqual({ ok: false, error: 'Only the Host Console can send startSession.' });
      const board = await server.connect('board');
      expect(board.snapshots.map(({ phase }) => phase)).toEqual(['setup']);
    },
  );

  it('takes no Host command from a Host Console tab that was taken over: it is disconnected', async () => {
    const takenOver = await server.connect('host');
    await send(takenOver, { type: 'pickPlaylist', playlistId: 'party' });
    await takenOver.snapshotWhere(loadedParty);
    const closed = closedBy(takenOver.socket);
    await server.connect('host');
    await closed;

    const sent = takenOver.socket.timeout(200).emitWithAck(COMMAND_EVENT, { type: 'startSession' });

    await expect(sent).rejects.toThrow();
    const board = await server.connect('board');
    expect(board.snapshots.map(({ phase }) => phase)).toEqual(['setup']);
  });

  it('lists the music source Playlists for the Host Console', async () => {
    const host = await server.connect('host');

    expect(await send(host, { type: 'listPlaylists' })).toEqual({ ok: true });

    const listed = await host.snapshotWhere(({ playlists }) => playlists?.status === 'listed');
    expect(listed.playlists).toEqual({
      status: 'listed',
      playlists: [
        { id: 'party', name: 'Party', itemCount: 4, unavailableReason: null },
        { id: 'chill', name: 'Chill', itemCount: 1, unavailableReason: null },
      ],
    });
  });

  it('shows the Host Console how many tracks of the picked Playlist loaded and how many were skipped', async () => {
    const host = await server.connect('host');

    await send(host, { type: 'pickPlaylist', playlistId: 'party' });

    expect((await host.snapshotWhere(loadedParty)).playlist).toEqual({
      status: 'loaded',
      id: 'party',
      name: 'Party',
      loadedCount: 2,
      skippedCount: 2,
    });
  });

  it('reports a Playlist the music source failed to load, and logs why', async () => {
    const host = await server.connect('host');
    server.music.failNext('loadPlaylist', new Error('Spotify is down'));

    await send(host, { type: 'pickPlaylist', playlistId: 'party' });

    const failed = await host.snapshotWhere(({ playlist }) => playlist?.status === 'failed');
    expect(failed.playlist).toEqual({
      status: 'failed',
      id: 'party',
      error: 'Could not load this Playlist.',
    });
    expect(server.logger.errors).toEqual([expect.stringContaining('Spotify is down')]);
  });

  it('shows the Host Console why the music source can’t load a Playlist, when it says', async () => {
    const host = await server.connect('host');
    server.music.failNext('loadPlaylist', new MusicSourceError('Blindspot needs Spotify Premium.'));

    await send(host, { type: 'pickPlaylist', playlistId: 'party' });

    const failed = await host.snapshotWhere(({ playlist }) => playlist?.status === 'failed');
    expect(failed.playlist).toEqual({
      status: 'failed',
      id: 'party',
      error: 'Blindspot needs Spotify Premium.',
    });
  });

  it('shows the Host Console why the music source can’t list the Playlists, when it says', async () => {
    const host = await server.connect('host');
    server.music.failNext(
      'listPlaylists',
      new MusicSourceError('Blindspot needs Spotify Premium.'),
    );

    await send(host, { type: 'listPlaylists' });

    const failed = await host.snapshotWhere(({ playlists }) => playlists?.status === 'failed');
    expect(failed.playlists).toEqual({
      status: 'failed',
      error: 'Blindspot needs Spotify Premium.',
    });
  });

  it('starts the Session: every display moves to Joining, and only the Host Console sees the Playlist', async () => {
    const host = await server.connect('host');
    await send(host, { type: 'pickPlaylist', playlistId: 'party' });
    await host.snapshotWhere(loadedParty);
    const board = await server.connect('board');
    const player = await server.connect('play');
    server.clock.advance(5_000);
    const next = [host, board, player].map((display) => display.nextSnapshot());

    const ack = await send(host, { type: 'startSession' });

    expect(ack).toEqual({ ok: true });
    const serverNow = server.clock.now();
    expect(await Promise.all(next)).toEqual([
      {
        phase: 'joining',
        serverNow,
        signIn: { status: 'notNeeded' },
        playlists: null,
        playlist: { status: 'loaded', id: 'party', name: 'Party', loadedCount: 2, skippedCount: 2 },
        settings: { roundLengthSeconds: 30, startPosition: 'start', fixedOffsetSeconds: 30 },
        players: [],
        round: null,
        tracksLeft: 2,
        // The server shuffles with a random seed, so either playable track may be up next.
        upNext: expect.objectContaining({ id: expect.stringMatching(/^p[14]$/) }),
        standings: null,
        failedTracks: [],
        playbackStopped: false,
        musicStop: null,
        themeTracks: ANY_THEME_TRACKS,
      },
      {
        phase: 'joining',
        serverNow,
        joinUrl: TEST_JOIN_URL,
        players: [],
        round: null,
        race: null,
        counts: null,
        reveal: null,
        revealedGuesses: null,
        standings: null,
      },
      {
        phase: 'joining',
        serverNow,
        you: null,
        round: null,
        reveal: null,
        counts: null,
        yourGuesses: null,
        yourDrafts: null,
        revealedGuesses: null,
        yourStanding: null,
        yourRoundScore: null,
        tracksLeft: 2,
        winners: null,
      },
    ]);
  });

  it('keeps the Session in Setup when the Host starts it before picking a Playlist', async () => {
    const host = await server.connect('host');

    await send(host, { type: 'startSession' });

    const board = await server.connect('board');
    expect(board.snapshots.map(({ phase }) => phase)).toEqual(['setup']);
  });

  it('goes back to Setup from Joining', async () => {
    const host = await server.connect('host');
    await send(host, { type: 'pickPlaylist', playlistId: 'party' });
    await host.snapshotWhere(loadedParty);
    await send(host, { type: 'startSession' });
    const board = await server.connect('board');
    const next = board.nextSnapshot();

    await send(host, { type: 'backToSetup' });

    expect((await next).phase).toBe('setup');
  });

  it('applies the Round settings the Host sets', async () => {
    const host = await server.connect('host');
    const settings: RoundSettings = {
      roundLengthSeconds: 90,
      startPosition: 'fixed',
      fixedOffsetSeconds: 120,
    };
    const next = host.nextSnapshot();

    expect(await send(host, { type: 'setRoundSettings', settings })).toEqual({ ok: true });

    expect((await next).settings).toEqual(settings);
  });

  const VALID = { roundLengthSeconds: 30, startPosition: 'start', fixedOffsetSeconds: 30 };

  it.each([
    ['a Round shorter than 10 s', { ...VALID, roundLengthSeconds: 5 }],
    ['a Round longer than 90 s', { ...VALID, roundLengthSeconds: 95 }],
    ['a Round length off the 5 s steps', { ...VALID, roundLengthSeconds: 32 }],
    ['a fixed offset before 0:00', { ...VALID, fixedOffsetSeconds: -5 }],
    ['a fixed offset past 2:00', { ...VALID, fixedOffsetSeconds: 125 }],
    ['a fixed offset off the 5 s steps', { ...VALID, fixedOffsetSeconds: 32 }],
    ['an unknown start position', { ...VALID, startPosition: 'chorus' }],
    ['missing settings', undefined],
  ])('rejects %s without changing the Session', async (_, settings) => {
    const host = await server.connect('host');

    const ack: CommandAck = await host.socket.emitWithAck(COMMAND_EVENT, {
      type: 'setRoundSettings',
      settings,
    });

    expect(ack).toMatchObject({ ok: false, error: expect.stringMatching(/^Invalid command/) });
    const again = await server.connect('host');
    expect(again.snapshots[0].settings).toEqual(VALID);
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

  it('tells a Player Controller its malformed command is invalid before checking who sent it', async () => {
    const player = await server.connect('play');

    const ack: CommandAck = await player.socket.emitWithAck(COMMAND_EVENT, {
      type: 'takeOverTheWorld',
    });

    expect(ack).toMatchObject({ ok: false, error: expect.stringMatching(/^Invalid command/) });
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

  describe('joining', () => {
    /** Starts a Session so joining is open. */
    async function startJoining() {
      const host = await server.connect('host');
      await send(host, { type: 'pickPlaylist', playlistId: 'party' });
      await host.snapshotWhere(loadedParty);
      await send(host, { type: 'startSession' });
      return host;
    }

    it('lets a Player join with a nickname and receive a playerToken', async () => {
      await startJoining();
      const player = await server.connect('play');

      const ack: CommandAck = await player.socket.emitWithAck(COMMAND_EVENT, {
        type: 'joinSession',
        nickname: 'Alice',
      });

      expect(ack).toEqual({ ok: true });
      const snapshot = await player.snapshotWhere((s) => s.you !== null);
      expect(snapshot.you).toMatchObject({ nickname: 'Alice' });
      expect(snapshot.you?.token).toEqual(expect.any(String));
    });

    it('refuses a join during Setup: the Session is not open yet', async () => {
      const player = await server.connect('play');

      const ack: CommandAck = await player.socket.emitWithAck(COMMAND_EVENT, {
        type: 'joinSession',
        nickname: 'Alice',
      });

      expect(ack).toEqual({ ok: false, error: 'The Session is not open yet.' });
    });

    it('refuses a nickname that an online Player holds, after normalization', async () => {
      await startJoining();
      const first = await server.connect('play');
      await first.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
      await first.snapshotWhere((s) => s.you !== null);
      const second = await server.connect('play');

      const ack: CommandAck = await second.socket.emitWithAck(COMMAND_EVENT, {
        type: 'joinSession',
        nickname: 'ALICE',
      });

      expect(ack).toEqual({ ok: false, error: 'That Nickname is taken.' });
    });

    it.each([
      ['only whitespace', '   '],
      ['longer than 16 characters', 'ABCDEFGHIJKLMNOPQ'],
    ])('refuses a Nickname that is %s, saying how long one may be', async (_, nickname) => {
      await startJoining();
      const player = await server.connect('play');

      const ack: CommandAck = await player.socket.emitWithAck(COMMAND_EVENT, {
        type: 'joinSession',
        nickname,
      });

      expect(ack).toEqual({ ok: false, error: 'Nicknames are 1–16 characters.' });
    });

    it('refuses the 13th join: the Session is full', async () => {
      await startJoining();
      for (let index = 0; index < 12; index++) {
        const player = await server.connect('play');
        await player.socket.emitWithAck(COMMAND_EVENT, {
          type: 'joinSession',
          nickname: `Player ${index + 1}`,
        });
      }
      const latecomer = await server.connect('play');

      const ack: CommandAck = await latecomer.socket.emitWithAck(COMMAND_EVENT, {
        type: 'joinSession',
        nickname: 'Latecomer',
      });

      expect(ack).toEqual({ ok: false, error: 'This Session is full: it has 12 Players.' });
    });

    it('shows the Host Console the Player list as Players join, with online dots', async () => {
      const host = await startJoining();
      const player = await server.connect('play');

      await player.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });

      const snapshot = await host.snapshotWhere((s) => s.players.length === 1);
      expect(snapshot.players).toEqual([
        { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
      ]);
    });

    it('marks a Player offline on the Host Console when their Controller disconnects', async () => {
      const host = await startJoining();
      const player = await server.connect('play');
      await player.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
      await host.snapshotWhere((s) => s.players.length === 1 && s.players[0].online);

      player.socket.disconnect();

      const snapshot = await host.snapshotWhere(
        (s) => s.players.length === 1 && !s.players[0].online,
      );
      expect(snapshot.players).toEqual([
        { nickname: 'Alice', color: '#FF2E93', online: false, points: 0 },
      ]);
    });

    it('lets a Player reconnect with their token and see their own snapshot', async () => {
      await startJoining();
      const first = await server.connect('play');
      await first.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
      const joined = await first.snapshotWhere((s) => s.you !== null);
      const token = joined.you!.token;
      first.socket.disconnect();

      const reconnected = await server.connect('play', token);

      expect(reconnected.snapshots[0].you).toEqual({
        nickname: 'Alice',
        token,
        color: '#FF2E93',
        points: 0,
      });
    });

    it('tells a Controller with a stale token its Session ended, and gives it no Player: the Session restarted', async () => {
      await startJoining();
      const phone = await server.connect('play', 'stale-token-from-an-old-session');

      expect(phone.events).toEqual([PLAYER_TOKEN_REJECTED_EVENT]);
      expect(phone.snapshots[0].you).toBeNull();
    });

    it('treats a token named like an object property as any unknown token', async () => {
      await startJoining();
      const phone = await server.connect('play', 'constructor');

      expect(phone.events).toEqual([PLAYER_TOKEN_REJECTED_EVENT]);
    });

    it('refuses a joinSession command from the Host Console', async () => {
      const host = await server.connect('host');

      const ack: CommandAck = await host.socket.emitWithAck(COMMAND_EVENT, {
        type: 'joinSession',
        nickname: 'Alice',
      });

      expect(ack).toEqual({
        ok: false,
        error: 'Only the Player Controller can send joinSession.',
      });
    });

    it('refuses a second join from a Controller that already joined', async () => {
      await startJoining();
      const player = await server.connect('play');
      await player.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
      await player.snapshotWhere((s) => s.you !== null);

      const ack: CommandAck = await player.socket.emitWithAck(COMMAND_EVENT, {
        type: 'joinSession',
        nickname: 'Bob',
      });

      expect(ack).toEqual({ ok: false, error: 'This Controller already joined.' });
    });

    it('keeps a Player online while any of their Controllers holds the token open', async () => {
      const host = await startJoining();
      const first = await server.connect('play');
      await first.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
      const joined = await first.snapshotWhere((s) => s.you !== null);
      const token = joined.you!.token;

      // A second tab opens with the same token.
      const second = await server.connect('play', token);
      await host.snapshotWhere((s) => s.players.length === 1 && s.players[0].online);

      // Closing one tab keeps the Player online.
      first.socket.disconnect();
      await second.snapshotWhere((s) => s.you !== null);

      // The Host Console still shows the Player online.
      const snapshot = await host.snapshotWhere((s) => s.players.length === 1);
      expect(snapshot.players[0].online).toBe(true);

      // Closing the last tab marks the Player offline.
      second.socket.disconnect();
      const offline = await host.snapshotWhere(
        (s) => s.players.length === 1 && !s.players[0].online,
      );
      expect(offline.players).toEqual([
        { nickname: 'Alice', color: '#FF2E93', online: false, points: 0 },
      ]);
    });

    it('tells every Controller of a removed Player, revokes their token and lets them join again', async () => {
      const host = await startJoining();
      const first = await server.connect('play');
      await first.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
      const token = (await first.snapshotWhere((s) => s.you !== null)).you!.token;
      const second = await server.connect('play', token);
      const removed = [first, second].map(
        ({ socket }) => new Promise<unknown>((resolve) => socket.on(PLAYER_REMOVED_EVENT, resolve)),
      );

      expect(await send(host, { type: 'removePlayer', nickname: 'Alice' })).toEqual({ ok: true });

      await Promise.all(removed);
      expect((await host.snapshotWhere((s) => s.players.length === 0)).players).toEqual([]);
      expect((await first.snapshotWhere((s) => s.you === null)).you).toBeNull();
      expect((await server.connect('play', token)).snapshots[0].you).toBeNull();
      expect(
        await first.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' }),
      ).toEqual({ ok: true });
    });

    it('tells a removed Player’s Controller so when it comes back with the old token', async () => {
      const host = await startJoining();
      const phone = await server.connect('play');
      await phone.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
      const token = (await phone.snapshotWhere((s) => s.you !== null)).you!.token;
      phone.socket.disconnect();
      await host.snapshotWhere((s) => s.players.length === 1 && !s.players[0].online);
      await send(host, { type: 'removePlayer', nickname: 'Alice' });

      const back = await server.connect('play', token);

      expect(back.events).toEqual([PLAYER_REMOVED_EVENT]);
    });

    describe('rejoining under an offline Player’s Nickname', () => {
      /** Alice joined and went offline 10 s ago: resolves with her old token. */
      async function aliceOffline(host: TestDisplay<'host'>): Promise<string> {
        const phone = await server.connect('play');
        await phone.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
        const token = (await phone.snapshotWhere((s) => s.you !== null)).you!.token;
        phone.socket.disconnect();
        await host.snapshotWhere((s) => s.players.length === 1 && !s.players[0].online);
        server.clock.advance(10_000);
        return token;
      }

      it('offers to rejoin as the offline Player when a join uses their Nickname', async () => {
        const host = await startJoining();
        await aliceOffline(host);
        const phone = await server.connect('play');

        const ack: CommandAck = await phone.socket.emitWithAck(COMMAND_EVENT, {
          type: 'joinSession',
          nickname: ' alice ',
        });

        expect(ack).toEqual({
          ok: false,
          error: 'That Nickname belongs to a Player who is offline.',
          rejoinAs: 'Alice',
        });
      });

      it('issues a new token on rejoin and brings the Player back online', async () => {
        const host = await startJoining();
        const old = await aliceOffline(host);
        const phone = await server.connect('play');

        const ack: CommandAck = await phone.socket.emitWithAck(COMMAND_EVENT, {
          type: 'rejoinSession',
          nickname: 'alice',
        });

        expect(ack).toEqual({ ok: true });
        const you = (await phone.snapshotWhere((s) => s.you !== null)).you!;
        expect(you.nickname).toBe('Alice');
        expect(you.token).not.toBe(old);
        const back = await host.snapshotWhere((s) => s.players[0]?.online === true);
        expect(back.players).toEqual([
          { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
        ]);

        phone.socket.disconnect();
        await host.snapshotWhere((s) => s.players[0]?.online === false);
      });

      it('tells a Controller that comes back with the old token its Player rejoined elsewhere', async () => {
        const host = await startJoining();
        const old = await aliceOffline(host);
        const phone = await server.connect('play');
        await phone.socket.emitWithAck(COMMAND_EVENT, { type: 'rejoinSession', nickname: 'Alice' });

        const stale = await server.connect('play', old);

        expect(stale.events).toEqual([PLAYER_REJOINED_EVENT]);
        expect(stale.snapshots[0].you).toBeNull();
      });

      it('refuses to rejoin as a Player who is online', async () => {
        await startJoining();
        const alice = await server.connect('play');
        await alice.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
        const phone = await server.connect('play');

        const ack: CommandAck = await phone.socket.emitWithAck(COMMAND_EVENT, {
          type: 'rejoinSession',
          nickname: 'Alice',
        });

        expect(ack).toEqual({ ok: false, error: 'That Nickname is taken.' });
      });

      it('refuses the rejoin once the old phone has come back before the tap', async () => {
        const host = await startJoining();
        const old = await aliceOffline(host);
        const phone = await server.connect('play');
        await phone.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
        await server.connect('play', old);

        const ack: CommandAck = await phone.socket.emitWithAck(COMMAND_EVENT, {
          type: 'rejoinSession',
          nickname: 'Alice',
        });

        expect(ack).toEqual({ ok: false, error: 'That Nickname is taken.' });
      });

      it('refuses a rejoin from a Controller that already joined', async () => {
        const host = await startJoining();
        await aliceOffline(host);
        const bob = await server.connect('play');
        await bob.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Bob' });

        const ack: CommandAck = await bob.socket.emitWithAck(COMMAND_EVENT, {
          type: 'rejoinSession',
          nickname: 'Alice',
        });

        expect(ack).toEqual({ ok: false, error: 'This Controller already joined.' });
      });
    });

    it('refuses removePlayer from a Player Controller', async () => {
      await startJoining();
      const player = await server.connect('play');

      expect(
        await player.socket.emitWithAck(COMMAND_EVENT, { type: 'removePlayer', nickname: 'Bob' }),
      ).toEqual({ ok: false, error: 'Only the Host Console can send removePlayer.' });
    });
  });

  describe('a Round', () => {
    /** One playable track, so the shuffle can only pick it: 200 s long, by two artists. */
    const solo = () =>
      new FakeMusicSource([
        {
          id: 'solo',
          name: 'Solo',
          items: [
            {
              kind: 'track',
              id: 'only-track',
              title: 'Secret Song',
              artists: ['Hidden Band', 'Masked Guest'],
              durationMs: 200_000,
            },
          ],
        },
      ]);

    /** A Session in Joining with Alice in, from a Host Console, a Board and Alice's Controller. */
    async function joined(music = solo()) {
      await server.close();
      server = await startTestServer({ music });
      const host = await server.connect('host');
      await send(host, { type: 'pickPlaylist', playlistId: 'solo' });
      await host.snapshotWhere(loadedParty);
      await send(host, {
        type: 'setRoundSettings',
        settings: { roundLengthSeconds: 30, startPosition: 'fixed', fixedOffsetSeconds: 45 },
      });
      await send(host, { type: 'startSession' });
      const board = await server.connect('board');
      const player = await server.connect('play');
      await player.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
      await player.snapshotWhere((snapshot) => snapshot.you !== null);
      return { host, board, player };
    }

    it('plays the track at the start position, and starts the timer only once the Host Console reports it playing', async () => {
      const { host, board, player } = await joined();

      expect(await send(host, { type: 'startRound' })).toEqual({ ok: true });
      const started = await board.snapshotWhere((snapshot) => snapshot.phase === 'round');
      expect(started.round).toEqual({ number: 1, roundEndsAt: null });
      expect(server.music.plays).toEqual([{ trackId: 'only-track', offsetMs: 45_000 }]);

      server.clock.advance(800);
      const playingAt = server.clock.now();
      expect(await send(host, { type: 'trackPlaying', round: 1, trackId: 'only-track' })).toEqual({
        ok: true,
      });

      const timed = (snapshot: { round: { roundEndsAt: number | null } | null }) =>
        snapshot.round?.roundEndsAt != null;
      for (const display of [host, board, player] as TestDisplay<Display>[]) {
        const snapshot = await display.snapshotWhere(timed);
        expect(snapshot.round?.roundEndsAt).toBe(playingAt + 30_000);
        expect(snapshot.serverNow).toBe(playingAt);
      }
    });

    /** Starts the first Round and reports its track playing. */
    async function playing(music?: FakeMusicSource) {
      const displays = await joined(music);
      await send(displays.host, { type: 'startRound' });
      await send(displays.host, { type: 'trackPlaying', round: 1, trackId: 'only-track' });
      return displays;
    }

    const revealed = (snapshot: { phase: string }) => snapshot.phase === 'reveal';

    it('keeps the timer through a Host Console refresh, and resumes the track where it would be by now', async () => {
      const { host, board } = await playing();
      const endsAt = server.clock.now() + 30_000;

      host.socket.disconnect();
      server.clock.advance(12_000);
      const reloaded = await server.connect('host');
      const snapshot = await reloaded.snapshotWhere((candidate) => candidate.phase === 'round');
      expect(snapshot.round?.roundEndsAt).toBe(endsAt);

      expect(await send(reloaded, { type: 'resumeMusic', round: 1 })).toEqual({ ok: true });
      expect(server.music.plays.at(-1)).toEqual({ trackId: 'only-track', offsetMs: 57_000 });

      server.clock.advance(18_000);
      expect((await board.snapshotWhere(revealed)).phase).toBe('reveal');
    });

    it('reveals the track on the Board and the Player Controllers once the timer runs out', async () => {
      const { board, player } = await playing();

      server.clock.advance(29_999);
      expect(board.snapshots.at(-1)?.phase).toBe('round');
      server.clock.advance(1);

      const reveal = {
        title: 'Secret Song',
        artists: ['Hidden Band', 'Masked Guest'],
        coverUrl: null,
      };
      expect((await board.snapshotWhere(revealed)).reveal).toEqual(reveal);
      expect((await player.snapshotWhere(revealed)).reveal).toEqual(reveal);
      expect(server.music.pauses).toBe(1);
    });

    it('reveals the track when the Host ends the Round early, and the timeout then changes nothing', async () => {
      const { host, board } = await playing();
      server.clock.advance(10_000);

      expect(await send(host, { type: 'endRound' })).toEqual({ ok: true });
      await board.snapshotWhere(revealed);
      expect(server.music.pauses).toBe(1);
      const count = board.snapshots.length;
      server.clock.advance(60_000);

      await send(host, { type: 'listPlaylists' }); // a round trip, so a late broadcast would have arrived
      expect(board.snapshots.slice(count).map(({ phase }) => phase)).not.toContain('round');
      expect(board.snapshots.at(-1)?.phase).toBe('reveal');
    });

    it('never sends the Board or a Player Controller anything of the track before the Reveal', async () => {
      const { board, player } = await playing();
      server.clock.advance(30_000);
      await board.snapshotWhere(revealed);
      await player.snapshotWhere(revealed);

      const beforeReveal = [...board.snapshots, ...player.snapshots].filter(
        (snapshot) => !revealed(snapshot),
      );
      expect(beforeReveal.length).toBeGreaterThan(2);
      for (const snapshot of beforeReveal) {
        expect(JSON.stringify(snapshot)).not.toMatch(
          /only-track|Secret Song|Hidden Band|Masked Guest/,
        );
      }
    });

    describe('Guesses', () => {
      const guess = (display: TestDisplay<'play'>, command: Command): Promise<CommandAck> =>
        display.socket.emitWithAck(COMMAND_EVENT, command);

      /** The first Round playing, with Alice and Bob in. */
      async function bothPlaying() {
        const displays = await joined();
        const bob = await server.connect('play');
        await bob.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Bob' });
        await bob.snapshotWhere((snapshot) => snapshot.you !== null);
        await send(displays.host, { type: 'startRound' });
        await send(displays.host, { type: 'trackPlaying', round: 1, trackId: 'only-track' });
        await bob.snapshotWhere((snapshot) => snapshot.round?.roundEndsAt != null);
        return { ...displays, alice: displays.player, bob };
      }

      it('shows the Host Console each Guess text as it arrives', async () => {
        const { host, alice } = await bothPlaying();

        expect(
          await guess(alice, { type: 'sendGuess', field: 'title', text: '  Secret Song ' }),
        ).toEqual({ ok: true });
        expect(await guess(alice, { type: 'passGuess', field: 'artist' })).toEqual({ ok: true });

        const snapshot = await host.snapshotWhere(
          (s) => s.round?.guesses[0].guesses.artist != null,
        );
        expect(snapshot.round?.guesses).toEqual([
          {
            nickname: 'Alice',
            guesses: {
              title: { status: 'sent', text: 'Secret Song' },
              artist: { status: 'passed' },
            },
            judgements: null,
            score: null,
            hostCalls: { title: false, artist: false },
          },
          {
            nickname: 'Bob',
            guesses: { title: null, artist: null },
            judgements: null,
            score: null,
            hostCalls: { title: false, artist: false },
          },
        ]);
      });

      it('refuses a second Send or Pass on a locked field', async () => {
        const { alice } = await bothPlaying();
        await guess(alice, { type: 'passGuess', field: 'title' });

        const locked = { ok: false, error: 'You already sent or passed this field.' };
        expect(await guess(alice, { type: 'sendGuess', field: 'title', text: 'Late' })).toEqual(
          locked,
        );
        expect(await guess(alice, { type: 'passGuess', field: 'title' })).toEqual(locked);
      });

      it('refuses a Guess from a Controller that has not joined', async () => {
        await bothPlaying();
        const stranger = await server.connect('play');

        expect(await guess(stranger, { type: 'passGuess', field: 'title' })).toEqual({
          ok: false,
          error: 'Join the Session before you guess.',
        });
      });

      it('refuses a Guess from a Player who joined during the Round', async () => {
        await bothPlaying();
        const carol = await server.connect('play');
        await carol.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Carol' });

        expect(await guess(carol, { type: 'passGuess', field: 'title' })).toEqual({
          ok: false,
          error: 'You joined during this Round: you play from the next one.',
        });
      });

      it('refuses a Send with no text', async () => {
        const { alice } = await bothPlaying();

        const ack = await guess(alice, { type: 'sendGuess', field: 'title', text: '   ' });

        expect(ack.ok).toBe(false);
        expect(ack).toMatchObject({ error: expect.stringContaining('Invalid command') });
      });

      it('refuses a Guess before the track plays', async () => {
        const { host, player } = await joined();
        await send(host, { type: 'startRound' });

        expect(await guess(player, { type: 'passGuess', field: 'title' })).toEqual({
          ok: false,
          error: 'Guessing is closed: it opens with the track and ends at the Reveal.',
        });
      });

      it('never sends a Player another Player’s Guess or Draft text, nor the Board any, before the Reveal', async () => {
        const { host, board, alice, bob } = await bothPlaying();
        await guess(bob, { type: 'draftGuess', field: 'title', text: 'Bob-title-draft' });
        await guess(alice, { type: 'sendGuess', field: 'title', text: 'Alice-title-guess' });
        await guess(bob, { type: 'sendGuess', field: 'artist', text: 'Bob-artist-guess' });
        await guess(alice, { type: 'sendGuess', field: 'artist', text: 'Alice-artist-guess' });
        await guess(bob, { type: 'passGuess', field: 'title' });
        await alice.snapshotWhere((s) => s.yourGuesses?.artist != null);
        await bob.snapshotWhere((s) => s.yourGuesses?.title != null);
        server.clock.advance(30_000);
        for (const display of [board, alice, bob] as TestDisplay<Display>[]) {
          await display.snapshotWhere(revealed);
        }

        const beforeReveal = <S extends { phase: string }>(snapshots: S[]) =>
          snapshots.filter((snapshot) => !revealed(snapshot)).map((s) => JSON.stringify(s));
        expect(alice.snapshots.some((s) => s.yourGuesses?.title?.status === 'sent')).toBe(true);
        for (const snapshot of beforeReveal(alice.snapshots)) {
          expect(snapshot).not.toContain('Bob-');
        }
        for (const snapshot of beforeReveal(bob.snapshots)) {
          expect(snapshot).not.toContain('Alice-');
        }
        for (const snapshot of beforeReveal(board.snapshots)) {
          expect(snapshot).not.toMatch(/Alice-|Bob-/);
        }
        expect(bob.snapshots.some((s) => s.yourDrafts?.title === 'Bob-title-draft')).toBe(true);
        for (const snapshot of beforeReveal(host.snapshots)) {
          expect(snapshot).not.toContain('Bob-title-draft');
        }
      });

      it('lists every Player’s Guesses on the Board and the phones at the Reveal, judged', async () => {
        const { host, board, alice, bob } = await bothPlaying();
        await guess(alice, { type: 'sendGuess', field: 'title', text: 'Secret Song' });
        await guess(bob, { type: 'passGuess', field: 'artist' });
        await send(host, { type: 'endRound' });

        const everyone = [
          {
            nickname: 'Alice',
            guesses: { title: { status: 'sent', text: 'Secret Song' }, artist: null },
            judgements: { title: 'right', artist: 'passed' },
            score: { points: 3, grade: 'great' },
            hostCalls: { title: false, artist: false },
          },
          {
            nickname: 'Bob',
            guesses: { title: null, artist: { status: 'passed' } },
            judgements: { title: 'passed', artist: 'passed' },
            score: { points: 0, grade: 'missed' },
            hostCalls: { title: false, artist: false },
          },
        ];
        for (const phone of [alice, bob]) {
          expect((await phone.snapshotWhere(revealed)).revealedGuesses).toEqual(everyone);
        }
        expect((await board.snapshotWhere(revealed)).revealedGuesses).toEqual([
          { ...everyone[0], color: PLAYER_COLORS[0] },
          { ...everyone[1], color: PLAYER_COLORS[1] },
        ]);
      });
      it('pushes a Draft only to its Player’s Controllers: no other display is sent a snapshot', async () => {
        const { host, board, alice, bob } = await bothPlaying();
        const bobsToken = (await bob.snapshotWhere((s) => s.you !== null)).you?.token;
        const bobsOtherTab = await server.connect('play', bobsToken);
        const others = [host, board, alice] as TestDisplay<Display>[];
        const before = others.map((display) => display.snapshots.length);

        await guess(bob, { type: 'draftGuess', field: 'title', text: 'Secret' });

        for (const phone of [bob, bobsOtherTab]) {
          await phone.snapshotWhere((s) => s.yourDrafts?.title === 'Secret');
        }
        // A refused command is a round trip on each socket: a push sent before it has arrived.
        for (const display of others) {
          await display.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'X' });
        }
        expect(others.map((display) => display.snapshots.length)).toEqual(before);
      });

      it('submits a Player’s last draft when time runs out, even once their phone went offline', async () => {
        const { board, alice } = await bothPlaying();
        expect(await guess(alice, { type: 'draftGuess', field: 'title', text: 'Secret' })).toEqual({
          ok: true,
        });
        await guess(alice, { type: 'draftGuess', field: 'title', text: 'Secret Song' });
        alice.socket.disconnect();

        server.clock.advance(30_000);

        expect((await board.snapshotWhere(revealed)).revealedGuesses?.[0].guesses).toEqual({
          title: { status: 'sent', text: 'Secret Song' },
          artist: null,
        });
      });

      it('restores a reconnecting Player’s locked field, Draft and points: a phone lock or reload costs nothing', async () => {
        const { host, alice } = await bothPlaying();
        const token = (await alice.snapshotWhere((s) => s.you !== null)).you!.token;
        await guess(alice, { type: 'sendGuess', field: 'title', text: 'Secret Song' });
        await guess(alice, { type: 'draftGuess', field: 'artist', text: 'Hidden' });
        alice.socket.disconnect();
        await host.snapshotWhere((s) => s.players.some((p) => p.nickname === 'Alice' && !p.online));

        const back = await server.connect('play', token);

        expect(back.snapshots[0]).toMatchObject({
          you: { nickname: 'Alice', token },
          yourGuesses: { title: { status: 'sent', text: 'Secret Song' }, artist: null },
          yourDrafts: { title: '', artist: 'Hidden' },
        });
        expect(await guess(back, { type: 'passGuess', field: 'title' })).toMatchObject({
          ok: false,
        });
        await host.snapshotWhere((s) => s.players.some((p) => p.nickname === 'Alice' && p.online));

        await send(host, { type: 'endRound' });
        await back.snapshotWhere(revealed);
        back.socket.disconnect();
        const again = await server.connect('play', token);

        expect(again.snapshots[0]).toMatchObject({
          you: { nickname: 'Alice', token },
          yourStanding: { points: 3, rank: 1 },
        });
      });

      it('reveals the track 10 s after the last Player still guessing goes offline', async () => {
        const { host, board, alice, bob } = await bothPlaying();
        await guess(alice, { type: 'passGuess', field: 'title' });
        await guess(alice, { type: 'passGuess', field: 'artist' });
        bob.socket.disconnect();
        await host.snapshotWhere((s) => s.players.some((p) => p.nickname === 'Bob' && !p.online));

        server.clock.advance(9_999);
        await send(host, { type: 'listPlaylists' }); // a round trip, so an early Reveal would have arrived
        expect(board.snapshots.at(-1)?.phase).toBe('round');
        server.clock.advance(1);

        await board.snapshotWhere(revealed);
        expect(server.music.pauses).toBe(1);
      });
    });

    describe('New Session', () => {
      /** The Results of a Session of one Round, which Alice played. */
      async function results(music?: FakeMusicSource) {
        const displays = await playing(music);
        await send(displays.host, { type: 'endRound' });
        expect(await send(displays.host, { type: 'showResults' })).toEqual({ ok: true });
        await displays.player.snapshotWhere((snapshot) => snapshot.phase === 'results');
        return displays;
      }

      it('keeps the Spotify sign-in, the Playlist and settings, and refuses the old playerTokens', async () => {
        const signedIn = Object.assign(solo(), { signIn: (): SignIn => ({ status: 'signedIn' }) });
        const { host, player } = await results(signedIn);
        const token = player.snapshots.find(({ you }) => you)!.you!.token;

        const next = [host.nextSnapshot(), player.nextSnapshot()] as const;

        expect(await send(host, { type: 'newSession' })).toEqual({ ok: true });

        const setup = await next[0];
        expect(setup).toMatchObject({
          signIn: { status: 'signedIn' },
          playlist: { status: 'loaded', id: 'solo' },
          settings: { roundLengthSeconds: 30, startPosition: 'fixed', fixedOffsetSeconds: 45 },
          players: [],
          round: null,
        });
        expect(setup.phase).toBe('setup');
        expect((await next[1]).you).toBeNull();
        const reconnected = await server.connect('play', token);
        expect(reconnected.snapshots[0].you).toBeNull();
        await send(host, { type: 'startSession' });
        expect(
          await player.socket.emitWithAck(COMMAND_EVENT, {
            type: 'sendGuess',
            field: 'title',
            text: 'x',
          }),
        ).toEqual({ ok: false, error: 'Join the Session before you guess.' });
      });

      it('tells each connected Controller of the old Session that its Session ended', async () => {
        const { host, player } = await results();
        const told = new Promise((resolve) =>
          player.socket.on(PLAYER_TOKEN_REJECTED_EVENT, resolve),
        );

        await send(host, { type: 'newSession' });

        await told;
      });

      it('lets a Controller of the old Session join the new one', async () => {
        const { host, player } = await results();
        await send(host, { type: 'newSession' });
        await send(host, { type: 'startSession' });

        expect(
          await player.socket.emitWithAck(COMMAND_EVENT, {
            type: 'joinSession',
            nickname: 'Alice',
          }),
        ).toEqual({ ok: true });
        const rejoined = await host.snapshotWhere((snapshot) => snapshot.players.length === 1);
        expect(rejoined.players).toEqual([
          { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
        ]);
      });

      it('refuses a join at the Results: the Session has ended', async () => {
        await results();
        const late = await server.connect('play');

        expect(
          await late.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Bob' }),
        ).toEqual({ ok: false, error: 'This Session has ended.' });
      });
    });

    it('refuses the first Round while no Player has joined', async () => {
      const host = await server.connect('host');
      await send(host, { type: 'pickPlaylist', playlistId: 'party' });
      await host.snapshotWhere(loadedParty);
      await send(host, { type: 'startSession' });

      expect(await send(host, { type: 'startRound' })).toEqual({
        ok: false,
        error: 'Wait for at least one Player to join before the first Round.',
      });
      expect(server.music.plays).toEqual([]);
    });
  });

  describe('a track that fails to play', () => {
    /** Five playable tracks, so play can stop after 3 failures with tracks left. */
    const five = () =>
      new FakeMusicSource([
        {
          id: 'five',
          name: 'Five',
          items: ['f1', 'f2', 'f3', 'f4', 'f5'].map((id) => ({
            kind: 'track' as const,
            id,
            title: `Song ${id}`,
            artists: ['Band'],
          })),
        },
      ]);

    /** A Session in Joining with Alice in, from a Host Console and a Board, its tracks shuffled. */
    async function joined() {
      await server.close();
      server = await startTestServer({ music: five() });
      const host = await server.connect('host');
      await send(host, { type: 'pickPlaylist', playlistId: 'five' });
      await host.snapshotWhere(loadedParty);
      await send(host, { type: 'startSession' });
      const board = await server.connect('board');
      const player = await server.connect('play');
      await player.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
      const { upNext } = await host.snapshotWhere((snapshot) => snapshot.players.length === 1);
      return { host, board, firstTrackId: upNext!.id };
    }

    /** The track the Host Console shows for the Round still starting. */
    const starting = (host: TestDisplay<'host'>) =>
      host.snapshotWhere((snapshot) => snapshot.phase === 'round');

    it('skips a track the music source fails to play, and plays the next one in the same Round', async () => {
      const { host, board, firstTrackId } = await joined();
      server.music.failTrack(firstTrackId);

      expect(await send(host, { type: 'startRound' })).toEqual({ ok: true });

      const skipped = await host.snapshotWhere((snapshot) => snapshot.failedTracks.length === 1);
      expect(skipped.phase).toBe('round');
      expect(skipped.round?.number).toBe(1);
      expect(skipped.failedTracks[0].title).toBe(`Song ${firstTrackId}`);
      expect(server.music.plays).toHaveLength(1);
      expect(server.music.plays[0].trackId).not.toBe(firstTrackId);
      await send(host, { type: 'listPlaylists' }); // a round trip, so the skip's broadcast has arrived
      expect(board.snapshots.at(-1)).toMatchObject({
        phase: 'round',
        round: { number: 1, roundEndsAt: null },
      });
    });

    it('skips a track the Host Console has not reported playing within 5 s', async () => {
      const { host, firstTrackId } = await joined();
      await send(host, { type: 'startRound' });
      await starting(host);

      server.clock.advance(4_999);
      await send(host, { type: 'listPlaylists' }); // a round trip, so a late broadcast would have arrived
      expect(host.snapshots.at(-1)?.failedTracks).toEqual([]);
      server.clock.advance(1);

      const skipped = await host.snapshotWhere((snapshot) => snapshot.failedTracks.length === 1);
      expect(skipped.failedTracks[0].title).toBe(`Song ${firstTrackId}`);
      expect(server.music.plays.map(({ trackId }) => trackId)).toEqual([
        firstTrackId,
        server.music.plays[1].trackId,
      ]);
      expect(server.music.plays[1].trackId).not.toBe(firstTrackId);
    });

    it('opens the Round once the next track plays, not on a late report for the skipped one', async () => {
      const { host, board, firstTrackId } = await joined();
      await send(host, { type: 'startRound' });
      server.clock.advance(5_000);
      const skipped = await host.snapshotWhere((snapshot) => snapshot.failedTracks.length === 1);

      await send(host, { type: 'trackPlaying', round: 1, trackId: firstTrackId });
      await send(host, { type: 'listPlaylists' }); // a round trip, so a broadcast would have arrived
      expect(board.snapshots.at(-1)?.round?.roundEndsAt).toBeNull();

      await send(host, { type: 'trackPlaying', round: 1, trackId: skipped.round!.track.id });
      const opened = await board.snapshotWhere((snapshot) => snapshot.round?.roundEndsAt != null);
      server.clock.advance(5_000);
      await send(host, { type: 'listPlaylists' });

      expect(opened.round?.number).toBe(1);
      expect(server.music.plays).toHaveLength(2);
      expect(host.snapshots.at(-1)?.failedTracks).toEqual([]);
    });

    it('stops between Rounds after 3 failures in a row, and pauses the music', async () => {
      const { host, board } = await joined();
      await send(host, { type: 'startRound' });

      server.clock.advance(15_000);

      const stopped = await host.snapshotWhere((snapshot) => snapshot.failedTracks.length === 3);
      expect(stopped.phase).toBe('joining');
      expect(stopped.playbackStopped).toBe(true);
      expect(stopped.tracksLeft).toBe(2);
      expect(server.music.plays).toHaveLength(3);
      expect(server.music.pauses).toBe(1);
      expect((await board.snapshotWhere((snapshot) => snapshot.phase === 'joining')).round).toBe(
        null,
      );
    });
  });

  describe('the music stopping', () => {
    /** Resolves with the first snapshot `host` receives from now on in which the music works again. */
    function reconnected(host: TestDisplay<'host'>): Promise<HostSnapshot> {
      const from = host.snapshots.length;
      return host.snapshotWhere(
        (snapshot) => host.snapshots.indexOf(snapshot) >= from && !snapshot.musicStop,
      );
    }

    /** A Session in Joining with Alice in, from a Host Console and a Board. */
    async function joined() {
      await server.close();
      server = await startTestServer({ music: music() });
      const host = await server.connect('host');
      await send(host, { type: 'pickPlaylist', playlistId: 'party' });
      await host.snapshotWhere(loadedParty);
      await send(host, { type: 'startSession' });
      const board = await server.connect('board');
      const player = await server.connect('play');
      await player.socket.emitWithAck(COMMAND_EVENT, { type: 'joinSession', nickname: 'Alice' });
      await host.snapshotWhere((snapshot) => snapshot.players.length === 1);
      return { host, board };
    }

    /** Round 1 on, its track playing: the music source has played it once. */
    async function playing() {
      const displays = await joined();
      const { host } = displays;
      await send(host, { type: 'startRound' });
      const { round } = await host.snapshotWhere((snapshot) => snapshot.phase === 'round');
      await send(host, { type: 'trackPlaying', round: 1, trackId: round!.track.id });
      await host.snapshotWhere((snapshot) => snapshot.round?.roundEndsAt != null);
      return { ...displays, trackId: round!.track.id };
    }

    it('shows the Host Console that the music stopped, when a play fails for the music source itself', async () => {
      const { host, board } = await joined();
      server.music.failNext('play', new MusicStoppedError('Your Spotify sign-in ran out.'));

      await send(host, { type: 'startRound' });

      const stopped = await host.snapshotWhere((snapshot) => snapshot.musicStop !== null);
      expect(stopped.musicStop).toEqual({
        reason: 'Your Spotify sign-in ran out.',
        reconnecting: false,
        reconnectFailed: false,
      });
      expect(stopped.phase).toBe('round');
      expect(stopped.failedTracks).toEqual([]);
      server.clock.advance(5_000);
      await send(host, { type: 'listPlaylists' }); // a round trip, so a skip's broadcast would have arrived
      expect(host.snapshots.at(-1)).toMatchObject({ phase: 'round', failedTracks: [] });
      expect(board.snapshots.at(-1)).not.toHaveProperty('musicStop');
    });

    it('shows the music stopped when the Host Console’s audio stops, and lets Reconnect start it again', async () => {
      const { host } = await playing();

      expect(
        await send(host, { type: 'musicStopped', reason: 'Spotify signed out this tab.' }),
      ).toEqual({ ok: true });

      const stopped = await host.snapshotWhere((snapshot) => snapshot.musicStop !== null);
      expect(stopped.musicStop?.reason).toBe('Spotify signed out this tab.');
      expect(stopped.phase).toBe('round');
      const working = reconnected(host);
      await send(host, { type: 'reconnectMusic' });
      expect((await working).phase).toBe('round');
    });

    it('never voids the Round, and refuses the next one until the music works again', async () => {
      const { host } = await playing();
      server.music.failNext('pause', new MusicStoppedError('Your Spotify sign-in ran out.'));

      await send(host, { type: 'endRound' });

      const revealed = await host.snapshotWhere((snapshot) => snapshot.musicStop !== null);
      expect(revealed.phase).toBe('reveal');
      expect(await send(host, { type: 'startRound' })).toEqual({
        ok: false,
        error: 'The music stopped: sign in again or reconnect before the next Round.',
      });
    });

    it('lets Rounds start again once Reconnect works, replaying nothing after a voided Round', async () => {
      const { host, trackId } = await playing();
      server.music.failNext('pause', new MusicStoppedError('Spotify is unreachable.'));
      await send(host, { type: 'voidRound' });
      await host.snapshotWhere((snapshot) => snapshot.musicStop !== null);

      const working = reconnected(host);
      expect(await send(host, { type: 'reconnectMusic' })).toEqual({ ok: true });

      expect((await working).phase).toBe('voided');
      expect(server.music.reconnects).toBe(1);
      expect(server.music.plays.map((play) => play.trackId)).toEqual([trackId]);
      expect(await send(host, { type: 'startRound' })).toEqual({ ok: true });
    });

    it('plays the track of a Round still starting from its start once Reconnect works', async () => {
      const { host, trackId } = await joined().then(async (displays) => {
        server.music.failNext('play', new MusicStoppedError('Spotify is unreachable.'));
        await send(displays.host, { type: 'startRound' });
        const { round } = await displays.host.snapshotWhere(
          (snapshot) => snapshot.musicStop !== null,
        );
        return { ...displays, trackId: round!.track.id };
      });

      const working = reconnected(host);
      await send(host, { type: 'reconnectMusic' });

      await working;
      expect(server.music.plays).toEqual([{ trackId, offsetMs: 0 }]);
    });

    it('words a failed reconnect for the Host when the music source gives no reason', async () => {
      const { host } = await joined();
      server.music.failNext('play', new MusicStoppedError('Spotify is unreachable.'));
      await send(host, { type: 'startRound' });
      await host.snapshotWhere((snapshot) => snapshot.musicStop !== null);
      server.music.failNext('reconnect', new Error('socket hang up'));

      await send(host, { type: 'reconnectMusic' });

      const failed = await host.snapshotWhere((snapshot) => !!snapshot.musicStop?.reconnectFailed);
      expect(failed.musicStop?.reason).toBe('Could not reconnect the music.');
      expect(server.logger.errors.join('\n')).toContain('socket hang up');
    });

    it('stays stopped when Reconnect fails too', async () => {
      const { host } = await joined();
      server.music.failNext('play', new MusicStoppedError('Spotify is unreachable.'));
      await send(host, { type: 'startRound' });
      await host.snapshotWhere((snapshot) => snapshot.musicStop !== null);
      server.music.failNext('reconnect', new MusicStoppedError('Spotify is unreachable.'));

      await send(host, { type: 'reconnectMusic' });
      await send(host, { type: 'listPlaylists' }); // a round trip, so the reconnect has settled

      expect(server.music.reconnects).toBe(0);
      expect(host.snapshots.at(-1)?.musicStop).toEqual({
        reason: 'Spotify is unreachable.',
        reconnecting: false,
        reconnectFailed: true,
      });
      expect(server.music.plays).toEqual([]);
    });
  });
});
