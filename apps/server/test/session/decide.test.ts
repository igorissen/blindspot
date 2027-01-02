import {
  type GuessField,
  PLAYER_COLORS,
  type PlayerToken,
  type PlaylistSummary,
  type RoundSettings,
} from '@blindspot/shared';
import { describe, expect, it } from 'vitest';
import {
  type Decision,
  decide as decideCore,
  initialSession,
  type SessionCommand,
  type SessionState,
  revocationOf,
} from '../../src/session/core/session.js';
import { type SnapshotContext, snapshotFor } from '../../src/session/core/snapshots.js';
import type { LoadedPlaylist, PlaylistItem, Track } from '../../src/music/music-source.js';

/**
 * Stands for the track the Round plays at the time in a `trackPlaying` report, so a scenario
 * needn't know how the Playlist was shuffled.
 */
const CURRENT_TRACK = '<current track>';

/** `decide`, with `CURRENT_TRACK` in a playing report read as the Round's track at the time. */
function decide(state: SessionState, command: SessionCommand, now: number): Decision {
  const named =
    command.type === 'trackPlaying' && command.trackId === CURRENT_TRACK
      ? { ...command, trackId: state.round?.track.id ?? CURRENT_TRACK }
      : command;
  return decideCore(state, named, now);
}

/** Runs commands in order from a fresh Session, one second apart. */
function run(...commands: SessionCommand[]): SessionState {
  return commands.reduce(
    (state, command, index) => decide(state, command, 1_000 * (index + 1)).state,
    initialSession(42),
  );
}

/** What the adapters hand a snapshot: the fake music source's sign-in state and a fixed join URL. */
const CONTEXT: SnapshotContext = {
  now: 0,
  signIn: { status: 'notNeeded' },
  joinUrl: 'http://192.168.1.5:8888/play',
  themeTracks: { lobby: ['lobby-track'], reveal: ['reveal-track'], results: ['results-track'] },
};

const PLAYLISTS: PlaylistSummary[] = [
  { id: 'party', name: 'Party', itemCount: 3, unavailableReason: null },
  { id: 'chill', name: 'Chill', itemCount: 1, unavailableReason: null },
];

function track(id: string): Track {
  return {
    id,
    title: `Track ${id}`,
    artists: ['Band', 'Guest'],
    durationMs: 200_000,
    coverUrl: `https://covers.example/${id}.jpg`,
  };
}

function playable(id: string): PlaylistItem {
  return { kind: 'track', playable: true, track: track(id) };
}

/** Three playable tracks, then one of each kind of item a load skips. */
const PARTY: LoadedPlaylist = {
  id: 'party',
  name: 'Party',
  items: [
    playable('t1'),
    { kind: 'episode' },
    playable('t2'),
    { kind: 'track', playable: false, track: track('greyed') },
    { kind: 'localFile' },
    playable('t3'),
  ],
};

/** Ten playable tracks, t1 to t10 in Playlist order. */
const TEN: LoadedPlaylist = {
  id: 'ten',
  name: 'Ten',
  items: Array.from({ length: 10 }, (_, index) => playable(`t${index + 1}`)),
};
const TEN_IDS = TEN.items.map((item) => (item.kind === 'track' ? item.track.id : ''));

/** A Session in Setup with `playlist` picked and loaded. */
function loaded(playlist: LoadedPlaylist, seed = 42): SessionState {
  const commands: SessionCommand[] = [
    { type: 'pickPlaylist', playlistId: playlist.id },
    { type: 'playlistLoaded', reference: playlist.id, playlist },
  ];
  return commands.reduce((state, command) => decide(state, command, 0).state, initialSession(seed));
}

const trackIds = (state: SessionState) => state.tracks.map(({ id }) => id);

function hostPlaylist(state: SessionState) {
  return snapshotFor(state, 'host', CONTEXT).playlist;
}

describe('decide', () => {
  it('starts a Session in Setup', () => {
    expect(initialSession(42).phase).toBe('setup');
  });

  describe('listing Playlists', () => {
    it('asks the music source for the Playlists when the Host Console wants them', () => {
      const { state, effects } = decide(initialSession(42), { type: 'listPlaylists' }, 1_000);

      expect(state.playlists).toEqual({ status: 'loading' });
      expect(effects).toEqual([{ type: 'listPlaylists' }, { type: 'broadcast' }]);
    });

    it('offers the Playlists once the music source has listed them', () => {
      const listing = run({ type: 'listPlaylists' });

      const { state, effects } = decide(
        listing,
        { type: 'playlistsListed', playlists: PLAYLISTS },
        2_000,
      );

      expect(state.playlists).toEqual({ status: 'listed', playlists: PLAYLISTS });
      expect(effects).toEqual([{ type: 'broadcast' }]);
    });

    it('reports a listing that failed', () => {
      const state = run(
        { type: 'listPlaylists' },
        { type: 'playlistsListFailed', error: 'Could not list your Playlists.' },
      );

      expect(state.playlists).toEqual({
        status: 'failed',
        error: 'Could not list your Playlists.',
      });
    });
  });

  describe('picking a Playlist', () => {
    it('loads the Playlist the Host picks', () => {
      const { state, effects } = decide(
        initialSession(42),
        { type: 'pickPlaylist', playlistId: 'party' },
        1_000,
      );

      expect(hostPlaylist(state)).toEqual({ status: 'loading', id: 'party' });
      expect(effects).toEqual([
        { type: 'loadPlaylist', reference: 'party' },
        { type: 'broadcast' },
      ]);
    });

    it('keeps the playable tracks and counts the unplayable tracks, episodes and local files it skips', () => {
      const state = run(
        { type: 'pickPlaylist', playlistId: 'party' },
        { type: 'playlistLoaded', reference: 'party', playlist: PARTY },
      );

      expect(hostPlaylist(state)).toEqual({
        status: 'loaded',
        id: 'party',
        name: 'Party',
        loadedCount: 3,
        skippedCount: 3,
      });
    });

    it('reports a Playlist that failed to load', () => {
      const state = run(
        { type: 'pickPlaylist', playlistId: 'party' },
        { type: 'playlistLoadFailed', reference: 'party', error: 'Could not load this Playlist.' },
      );

      expect(hostPlaylist(state)).toEqual({
        status: 'failed',
        id: 'party',
        error: 'Could not load this Playlist.',
      });
    });

    it('loads the Playlist from a link the Host pasted, and shows it by its own id once loaded', () => {
      const link = 'https://music.example/playlist/party';

      const { state, effects } = decide(
        initialSession(42),
        { type: 'pickPlaylistLink', link },
        1_000,
      );
      const loadedState = decide(
        state,
        { type: 'playlistLoaded', reference: link, playlist: PARTY },
        2_000,
      ).state;

      expect(hostPlaylist(state)).toEqual({ status: 'loading', id: link });
      expect(effects).toEqual([{ type: 'loadPlaylist', reference: link }, { type: 'broadcast' }]);
      expect(hostPlaylist(loadedState)).toMatchObject({
        status: 'loaded',
        id: 'party',
        loadedCount: 3,
      });
    });

    it('locks the Playlist against a pasted link once the Session has started', () => {
      const joining = decide(loaded(TEN), { type: 'startSession' }, 1_000).state;

      const { state, effects } = decide(
        joining,
        { type: 'pickPlaylistLink', link: 'https://music.example/playlist/party' },
        2_000,
      );

      expect(state).toEqual(joining);
      expect(effects).toEqual([]);
    });

    it('ignores a load that finishes after the Host picked another Playlist', () => {
      const state = run(
        { type: 'pickPlaylist', playlistId: 'party' },
        { type: 'pickPlaylist', playlistId: 'chill' },
        { type: 'playlistLoaded', reference: 'party', playlist: PARTY },
        { type: 'playlistLoadFailed', reference: 'party', error: 'Too late.' },
      );

      expect(hostPlaylist(state)).toEqual({ status: 'loading', id: 'chill' });
    });
  });

  describe('starting the Session', () => {
    it('moves from Setup to Joining and broadcasts the change', () => {
      const { state, effects } = decide(loaded(TEN), { type: 'startSession' }, 1_000);

      expect(state.phase).toBe('joining');
      expect(effects).toEqual([{ type: 'broadcast' }]);
    });

    it('snapshots the Playlist tracks in a shuffled order', () => {
      const { state } = decide(loaded(TEN), { type: 'startSession' }, 1_000);

      expect(trackIds(state)).not.toEqual(TEN_IDS);
      expect([...trackIds(state)].sort()).toEqual([...TEN_IDS].sort());
    });

    it('shuffles the same way for the same seed and differently for another', () => {
      const start = (seed: number) =>
        trackIds(decide(loaded(TEN, seed), { type: 'startSession' }, 1_000).state);

      expect(start(7)).toEqual(start(7));
      expect(start(7)).not.toEqual(start(8));
    });

    it('locks the Playlist: picking another one in Joining changes nothing', () => {
      const joining = decide(loaded(TEN), { type: 'startSession' }, 1_000).state;

      const { state, effects } = decide(
        joining,
        { type: 'pickPlaylist', playlistId: 'party' },
        2_000,
      );

      expect(state).toEqual(joining);
      expect(effects).toEqual([]);
    });

    it.each<[string, SessionState]>([
      ['no Playlist is picked', initialSession(42)],
      ['the Playlist is still loading', run({ type: 'pickPlaylist', playlistId: 'ten' })],
      [
        'the Playlist failed to load',
        run(
          { type: 'pickPlaylist', playlistId: 'ten' },
          { type: 'playlistLoadFailed', reference: 'ten', error: 'Gone.' },
        ),
      ],
      [
        'the Playlist has no playable track',
        loaded({ id: 'empty', name: 'Empty', items: [{ kind: 'episode' }] }),
      ],
    ])('stays in Setup when %s', (_, setup) => {
      const { state, effects } = decide(setup, { type: 'startSession' }, 1_000);

      expect(state).toEqual(setup);
      expect(effects).toEqual([]);
    });

    it('ignores startSession once the Session has started', () => {
      const joining = decide(loaded(TEN), { type: 'startSession' }, 1_000).state;

      const { state, effects } = decide(joining, { type: 'startSession' }, 2_000);

      expect(state).toEqual(joining);
      expect(effects).toEqual([]);
    });
  });

  describe('going back to Setup', () => {
    const joining = () => decide(loaded(TEN), { type: 'startSession' }, 1_000).state;

    it('returns from Joining to Setup with the Playlist still picked, and broadcasts the change', () => {
      const { state, effects } = decide(joining(), { type: 'backToSetup' }, 2_000);

      expect(state.phase).toBe('setup');
      expect(state.tracks).toEqual([]);
      expect(hostPlaylist(state)).toMatchObject({ status: 'loaded', id: 'ten', loadedCount: 10 });
      expect(effects).toEqual([{ type: 'broadcast' }]);
    });

    it('unlocks the Playlist, so the Host can pick another one', () => {
      const setup = decide(joining(), { type: 'backToSetup' }, 2_000).state;

      const { state } = decide(setup, { type: 'pickPlaylist', playlistId: 'party' }, 3_000);

      expect(hostPlaylist(state)).toEqual({ status: 'loading', id: 'party' });
    });

    it('shuffles again on the next Start Session', () => {
      const first = joining();
      const setup = decide(first, { type: 'backToSetup' }, 2_000).state;

      const second = decide(setup, { type: 'startSession' }, 3_000).state;

      expect(second.phase).toBe('joining');
      expect(trackIds(second)).not.toEqual(trackIds(first));
    });

    it('ignores backToSetup in Setup', () => {
      const setup = loaded(TEN);

      const { state, effects } = decide(setup, { type: 'backToSetup' }, 1_000);

      expect(state).toEqual(setup);
      expect(effects).toEqual([]);
    });
  });

  describe('Round settings', () => {
    const settings: RoundSettings = {
      roundLengthSeconds: 45,
      startPosition: 'random',
      fixedOffsetSeconds: 70,
    };
    const set: SessionCommand = { type: 'setRoundSettings', settings };

    it('starts with a 30 s Round from the start of the track, and a 0:30 fixed offset ready', () => {
      expect(snapshotFor(initialSession(42), 'host', CONTEXT).settings).toEqual({
        roundLengthSeconds: 30,
        startPosition: 'start',
        fixedOffsetSeconds: 30,
      });
    });

    it('shows the Host the settings they set, and broadcasts the change', () => {
      const { state, effects } = decide(initialSession(42), set, 1_000);

      expect(snapshotFor(state, 'host', CONTEXT).settings).toEqual(settings);
      expect(effects).toEqual([{ type: 'broadcast' }]);
    });

    it('lets the Host change them once the Session has started', () => {
      const joining = decide(loaded(TEN), { type: 'startSession' }, 1_000).state;

      const { state } = decide(joining, set, 2_000);

      expect(snapshotFor(state, 'host', CONTEXT).settings).toEqual(settings);
    });

    it('keeps them when going back to Setup', () => {
      const state = [set, { type: 'startSession' }, { type: 'backToSetup' }].reduce(
        (current, command) => decide(current, command as SessionCommand, 0).state,
        loaded(TEN),
      );

      expect(snapshotFor(state, 'host', CONTEXT).settings).toEqual(settings);
    });

    it.each(['board', 'play'] as const)('never shows them to the %s display', (display) => {
      expect(
        snapshotFor(decide(initialSession(42), set, 0).state, display, CONTEXT),
      ).not.toHaveProperty('settings');
    });
  });

  describe('joining', () => {
    const joining = () => decide(loaded(TEN), { type: 'startSession' }, 1_000).state;
    const join = (nickname: string, token: string): SessionCommand => ({
      type: 'joinSession',
      nickname,
      token,
    });

    it.each([
      ['Setup', initialSession(42)],
      [
        'Setup after backToSetup',
        decide(
          decide(joining(), join('Alice', 'tok-0'), 2_000).state,
          { type: 'backToSetup' },
          3_000,
        ).state,
      ],
    ])('refuses a join during %s: the Session is not open', (_, state) => {
      const { state: next, effects, refusal } = decide(state, join('Bob', 'tok-1'), 4_000);

      expect(next.players).toEqual(state.players);
      expect(effects).toEqual([]);
      expect(refusal).toBe('setup');
    });

    it('adds a Player who joins during Joining, online with the first neon color, and broadcasts the change', () => {
      const { state, effects, refusal } = decide(joining(), join('Alice', 'tok-1'), 2_000);

      expect(state.players).toEqual([
        {
          token: 'tok-1',
          nickname: 'Alice',
          normalizedNickname: 'alice',
          color: '#FF2E93',
          offlineSince: null,
        },
      ]);
      expect(effects).toEqual([{ type: 'broadcast' }]);
      expect(refusal).toBeUndefined();
    });

    /** Joins `count` Players named Player 1, Player 2… with tokens tok-1, tok-2… */
    const withPlayerCount = (count: number, from = joining()) =>
      Array.from({ length: count }, (_, index) => index + 1).reduce(
        (state, n) => decide(state, join(`Player ${n}`, `tok-${n}`), 2_000 + n).state,
        from,
      );
    const colors = (state: SessionState) => state.players.map((player) => player.color);

    it('gives 12 Players 12 distinct neon colors from the palette, in join order', () => {
      const state = withPlayerCount(12);

      expect(new Set(colors(state)).size).toBe(12);
      expect(colors(state)).toEqual([...PLAYER_COLORS]);
    });

    it('keeps a Player’s color when their Controller disconnects and reconnects', () => {
      const commands: SessionCommand[] = [
        { type: 'playerDisconnected', token: 'tok-1' },
        { type: 'playerConnected', token: 'tok-1' },
      ];
      const state = commands.reduce(
        (current, command, index) => decide(current, command, 5_000 + index).state,
        withPlayerCount(2),
      );

      expect(colors(state)).toEqual([PLAYER_COLORS[0], PLAYER_COLORS[1]]);
    });

    it('trims the nickname', () => {
      const { state } = decide(joining(), join('  Alice  ', 'tok-1'), 2_000);

      expect(state.players[0].nickname).toBe('Alice');
    });

    it.each([
      ['empty', ''],
      ['only whitespace', '   '],
      ['longer than 16 characters', 'ABCDEFGHIJKLMNOPQ'],
    ])('refuses a nickname that is %s', (_, nickname) => {
      const { state, effects, refusal } = decide(joining(), join(nickname, 'tok-1'), 2_000);

      expect(state.players).toEqual([]);
      expect(effects).toEqual([]);
      expect(refusal).toBe('invalid');
    });

    it('accepts a nickname of exactly 16 characters', () => {
      const { state } = decide(joining(), join('ABCDEFGHIJKLMNOP', 'tok-1'), 2_000);

      expect(state.players).toHaveLength(1);
    });

    it.each([
      ['the same name', 'alice'],
      ['different case', 'ALICE'],
      ['accents', 'Álice'],
      ['punctuation', 'Alice!'],
      ['extra whitespace', '  alice  '],
    ])('refuses a Nickname that matches a joined Player after normalization: %s', (_, nickname) => {
      const withAlice = decide(joining(), join('Alice', 'tok-1'), 2_000).state;

      const { state, effects, refusal } = decide(withAlice, join(nickname, 'tok-2'), 3_000);

      expect(state.players).toHaveLength(1);
      expect(effects).toEqual([]);
      expect(refusal).toBe('taken');
    });

    it('accepts “カ” once “ガ” has joined: a dakuten is not an accent', () => {
      const before = decide(joining(), join('ガ', 'tok-1'), 2_000).state;

      const { state, refusal } = decide(before, join('カ', 'tok-2'), 3_000);

      expect(refusal).toBeUndefined();
      expect(state.players.map(({ nickname }) => nickname)).toEqual(['ガ', 'カ']);
    });

    it('refuses a decomposed “カ” + U+3099 once a precomposed “ガ” has joined', () => {
      const before = decide(joining(), join('ガ', 'tok-1'), 2_000).state;

      expect(decide(before, join('カ\u3099', 'tok-2'), 3_000).refusal).toBe('taken');
    });

    it.each([
      ['BJORN', 'Bjørn'],
      ['Aelfric', 'Ælfric'],
      ['Weiss', 'Weiß'],
      ['Zoe', 'Zœ'],
      ['Lukasz', 'Łukasz'],
      ['Dorde', 'Đorđe'],
    ])(
      'refuses %j once %j has joined: ø, æ, ß, œ, ł and đ fold like accents',
      (nickname, joined) => {
        const before = decide(joining(), join(joined, 'tok-1'), 2_000).state;

        expect(decide(before, join(nickname, 'tok-2'), 3_000).refusal).toBe('taken');
      },
    );

    it('refuses a Nickname held by a Player offline for 10 s as one to rejoin under, naming them', () => {
      const withAlice = decide(joining(), join('Alice', 'tok-1'), 2_000).state;
      const offline = decide(
        withAlice,
        { type: 'playerDisconnected', token: 'tok-1' },
        3_000,
      ).state;

      const decision = decide(offline, join('alice', 'tok-2'), 13_000);

      expect(decision).toEqual({
        state: offline,
        effects: [],
        refusal: 'rejoinable',
        rejoinAs: 'Alice',
      });
    });

    it('refuses a Nickname whose Player went offline less than 10 s ago as taken: a locked phone keeps it', () => {
      const withAlice = decide(joining(), join('Alice', 'tok-1'), 2_000).state;
      const offline = decide(
        withAlice,
        { type: 'playerDisconnected', token: 'tok-1' },
        3_000,
      ).state;

      expect(decide(offline, join('alice', 'tok-2'), 12_999).refusal).toBe('taken');
    });

    it('offers to rejoin under an offline Player’s Nickname in a full Session: rejoining takes no slot', () => {
      const full = decide(
        withPlayerCount(12),
        { type: 'playerDisconnected', token: 'tok-3' },
        3_000,
      ).state;

      expect(decide(full, join('Player 3', 'tok-new'), 13_000).refusal).toBe('rejoinable');
    });

    it('refuses the 13th join: the Session is full', () => {
      const state = Array.from({ length: 12 }, (_, index) => `Player ${index + 1}`).reduce(
        (current, nickname, index) =>
          decide(current, join(nickname, `tok-${index}`), 2_000 + index).state,
        joining(),
      );

      const { state: full, effects, refusal } = decide(state, join('Latecomer', 'tok-13'), 3_000);

      expect(full.players).toHaveLength(12);
      expect(effects).toEqual([]);
      expect(refusal).toBe('full');
    });

    it('marks a Player offline when their token disconnects, and online when it reconnects', () => {
      const withAlice = decide(joining(), join('Alice', 'tok-1'), 2_000).state;

      const offline = decide(withAlice, { type: 'playerDisconnected', token: 'tok-1' }, 3_000);
      expect(snapshotFor(offline.state, 'host', CONTEXT).players).toEqual([
        { nickname: 'Alice', color: '#FF2E93', online: false, points: 0 },
      ]);
      expect(offline.effects).toEqual([
        { type: 'scheduleDisconnectGrace', token: 'tok-1', delayMs: 10_000 },
        { type: 'broadcast' },
      ]);

      const online = decide(offline.state, { type: 'playerConnected', token: 'tok-1' }, 4_000);
      expect(snapshotFor(online.state, 'host', CONTEXT).players).toEqual([
        { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
      ]);
    });

    it('ignores a connection report for an unknown token', () => {
      const { state, effects } = decide(
        joining(),
        { type: 'playerConnected', token: 'nope' },
        2_000,
      );

      expect(state.players).toEqual([]);
      expect(effects).toEqual([]);
    });

    it('keeps joined Players when going back to Setup', () => {
      const withAlice = decide(joining(), join('Alice', 'tok-1'), 2_000).state;
      const setup = decide(withAlice, { type: 'backToSetup' }, 3_000).state;

      expect(setup.players).toHaveLength(1);
    });

    describe('snapshots', () => {
      const withPlayers = () => {
        const withAlice = decide(joining(), join('Alice', 'tok-1'), 2_000).state;
        const withBob = decide(withAlice, join('Bob', 'tok-2'), 3_000).state;
        return decide(withBob, { type: 'playerDisconnected', token: 'tok-2' }, 4_000).state;
      };

      it('shows the Host Console every Player with their neon color and online dot', () => {
        const snapshot = snapshotFor(withPlayers(), 'host', CONTEXT);

        expect(snapshot.players).toEqual([
          { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
          { nickname: 'Bob', color: '#1FE5FF', online: false, points: 0 },
        ]);
      });

      it('tells the Board which Players are offline, so it dims their cards', () => {
        const snapshot = snapshotFor(withPlayers(), 'board', CONTEXT);

        expect(snapshot.players.map(({ nickname, online }) => ({ nickname, online }))).toEqual([
          { nickname: 'Alice', online: true },
          { nickname: 'Bob', online: false },
        ]);
      });

      it('tells a Player Controller who has not joined that it has no Player yet', () => {
        const snapshot = snapshotFor(joining(), 'play', CONTEXT);

        expect(snapshot.you).toBeNull();
      });

      it('tells a Player Controller its own nickname, token, neon color and points, and no other Player’s', () => {
        expect(snapshotFor(withPlayers(), 'play', CONTEXT, 'tok-1').you).toEqual({
          nickname: 'Alice',
          token: 'tok-1',
          color: '#FF2E93',
          points: 0,
        });
        expect(snapshotFor(withPlayers(), 'play', CONTEXT, 'tok-2').you).toMatchObject({
          nickname: 'Bob',
          color: '#1FE5FF',
        });
      });

      it('tells a Player Controller with an unknown token that it has no Player', () => {
        const snapshot = snapshotFor(withPlayers(), 'play', CONTEXT, 'stale-token');

        expect(snapshot.you).toBeNull();
      });

      it('never leaks a Player’s token to the Host Console or the Board', () => {
        const state = withPlayers();

        expect(snapshotFor(state, 'host', CONTEXT).players).not.toEqual(
          expect.arrayContaining([expect.objectContaining({ token: expect.any(String) })]),
        );
        expect(snapshotFor(state, 'board', CONTEXT)).toEqual({
          phase: 'joining',
          serverNow: 0,
          joinUrl: CONTEXT.joinUrl,
          players: [
            { nickname: 'Alice', color: '#FF2E93', online: true },
            { nickname: 'Bob', color: '#1FE5FF', online: false },
          ],
          round: null,
          race: null,
          counts: null,
          reveal: null,
          revealedGuesses: null,
          standings: null,
        });
      });
    });
  });

  describe('a Round', () => {
    const join = (nickname: string, token: string): SessionCommand => ({
      type: 'joinSession',
      nickname,
      token,
    });
    /** Joining with Alice (tok-1) and Bob (tok-2) in, the Playlist shuffled, and `settings` set. */
    const ready = (settings?: RoundSettings) => {
      const started = decide(loaded(TEN), { type: 'startSession' }, 1_000).state;
      const alice = decide(started, join('Alice', 'tok-1'), 2_000).state;
      const joined = decide(alice, join('Bob', 'tok-2'), 2_100).state;
      return settings
        ? decide(joined, { type: 'setRoundSettings', settings }, 2_500).state
        : joined;
    };

    it('plays the first shuffled track from its start when the Host starts the first Round', () => {
      const before = ready();
      const { state, effects } = decide(before, { type: 'startRound' }, 3_000);

      expect(state.phase).toBe('round');
      expect(effects).toEqual([
        { type: 'playTrack', round: 1, trackId: before.tracks[0].id, offsetMs: 0 },
        { type: 'schedulePlaybackTimeout', round: 1, trackId: before.tracks[0].id, delayMs: 5_000 },
        { type: 'broadcast' },
      ]);
    });

    it('starts at the fixed offset, pulled back so the 200 s track outlasts a 90 s Round', () => {
      const before = ready({
        roundLengthSeconds: 90,
        startPosition: 'fixed',
        fixedOffsetSeconds: 120,
      });
      const { effects } = decide(before, { type: 'startRound' }, 3_000);

      expect(effects).toContainEqual({
        type: 'playTrack',
        round: 1,
        trackId: before.tracks[0].id,
        offsetMs: 110_000,
      });
    });

    it('refuses the first Round while no Player has joined', () => {
      const before = decide(loaded(TEN), { type: 'startSession' }, 1_000).state;
      const { state, effects, refusal } = decide(before, { type: 'startRound' }, 3_000);

      expect(state).toBe(before);
      expect(effects).toEqual([]);
      expect(refusal).toBe('noPlayers');
    });

    it('starts a later Round while every Player is offline', () => {
      const first = decide(ready(), { type: 'startRound' }, 3_000).state;
      const revealed = decide(first, { type: 'endRound' }, 4_000).state;
      const aliceOff = decide(
        revealed,
        { type: 'playerDisconnected', token: 'tok-1' },
        5_000,
      ).state;
      const before = decide(aliceOff, { type: 'playerDisconnected', token: 'tok-2' }, 5_100).state;
      const { state, refusal } = decide(before, { type: 'startRound' }, 6_000);

      expect(refusal).toBeUndefined();
      expect(state.phase).toBe('round');
      expect(state.round?.number).toBe(2);
    });

    /** The first Round started at 3 s, its track not playing yet. */
    const starting = (settings?: RoundSettings) =>
      decide(ready(settings), { type: 'startRound' }, 3_000).state;

    it('has no end time until the Host Console reports the track playing', () => {
      expect(snapshotFor(starting(), 'host', CONTEXT).round?.roundEndsAt).toBeNull();
    });

    it('starts the timer when the Host Console reports the track playing, and schedules the timeout', () => {
      const settings: RoundSettings = {
        roundLengthSeconds: 20,
        startPosition: 'start',
        fixedOffsetSeconds: 30,
      };
      const { state, effects } = decide(
        starting(settings),
        { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK },
        3_400,
      );

      expect(snapshotFor(state, 'board', CONTEXT).round).toEqual({
        number: 1,
        roundEndsAt: 23_400,
      });
      expect(effects).toEqual([
        { type: 'scheduleTimeout', round: 1, delayMs: 20_000 },
        { type: 'broadcast' },
      ]);
    });

    it('keeps the timer it started when the Host Console reports playing again', () => {
      const playing = decide(
        starting(),
        { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK },
        3_400,
      ).state;
      const { state, effects } = decide(
        playing,
        { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK },
        9_000,
      );

      expect(state).toBe(playing);
      expect(effects).toEqual([]);
    });

    it('ignores a playing report for another Round', () => {
      const before = starting();
      const { state, effects } = decide(
        before,
        { type: 'trackPlaying', round: 2, trackId: CURRENT_TRACK },
        3_400,
      );

      expect(state).toBe(before);
      expect(effects).toEqual([]);
    });

    /** The first Round, its track playing since 3.4 s. */
    const playing = () =>
      decide(starting(), { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }, 3_400).state;

    it.each<[string, SessionCommand]>([
      ['times out', { type: 'roundTimedOut', round: 1 }],
      ['is ended early by the Host', { type: 'endRound' }],
    ])('moves to the Reveal when the Round %s, and pauses the music', (_, command) => {
      const { state, effects } = decide(playing(), command, 33_400);

      expect(state.phase).toBe('reveal');
      expect(effects).toEqual([{ type: 'pauseAudio' }, { type: 'broadcast' }]);
    });

    it('ignores a timeout for another Round', () => {
      const before = playing();
      const { state, effects } = decide(before, { type: 'roundTimedOut', round: 2 }, 33_400);

      expect(state).toBe(before);
      expect(effects).toEqual([]);
    });

    it('ignores a timeout that arrives after the Host ended the Round early', () => {
      const ended = decide(playing(), { type: 'endRound' }, 10_000).state;
      const { state, effects } = decide(ended, { type: 'roundTimedOut', round: 1 }, 33_400);

      expect(state).toBe(ended);
      expect(effects).toEqual([]);
    });

    describe('resuming the music after a Host Console refresh', () => {
      it('plays the track again from where it is now, leaving the timer as it was', () => {
        const before = starting({
          roundLengthSeconds: 30,
          startPosition: 'fixed',
          fixedOffsetSeconds: 60,
        });
        const running = decide(
          before,
          { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK },
          3_400,
        ).state;
        const { state, effects } = decide(running, { type: 'resumeMusic', round: 1 }, 15_400);

        expect(state).toBe(running);
        expect(effects).toEqual([
          { type: 'playTrack', round: 1, trackId: running.tracks[0].id, offsetMs: 72_000 },
        ]);
      });

      it('plays the track from its start position when it had not started playing yet', () => {
        const before = starting();
        const { state, effects } = decide(before, { type: 'resumeMusic', round: 1 }, 8_000);

        expect(state).toBe(before);
        expect(effects).toEqual([
          { type: 'playTrack', round: 1, trackId: before.tracks[0].id, offsetMs: 0 },
        ]);
      });

      it('ignores a resume for another Round', () => {
        const before = playing();
        const { state, effects } = decide(before, { type: 'resumeMusic', round: 2 }, 8_000);

        expect(state).toBe(before);
        expect(effects).toEqual([]);
      });

      it('resumes nothing once the Round has ended', () => {
        const ended = decide(playing(), { type: 'endRound' }, 10_000).state;
        const { state, effects } = decide(ended, { type: 'resumeMusic', round: 1 }, 11_000);

        expect(state).toBe(ended);
        expect(effects).toEqual([]);
      });
    });

    it('ignores endRound outside a Round', () => {
      const before = ready();
      const { state, effects } = decide(before, { type: 'endRound' }, 3_000);

      expect(state).toBe(before);
      expect(effects).toEqual([]);
    });

    const sendGuess = (token: string, field: GuessField, text: string): SessionCommand => ({
      type: 'sendGuess',
      token,
      field,
      text,
    });
    const passGuess = (token: string, field: GuessField): SessionCommand => ({
      type: 'passGuess',
      token,
      field,
    });

    describe('Guesses', () => {
      it('records a Guess the Player sends, timed when the server received it, and broadcasts it', () => {
        const { state, effects } = decide(
          playing(),
          sendGuess('tok-1', 'title', 'Track t1'),
          7_600,
        );

        expect(state.round?.guesses).toEqual([
          {
            token: 'tok-1',
            field: 'title',
            guess: { status: 'sent', text: 'Track t1' },
            receivedAt: 7_600,
            autoSubmitted: false,
          },
        ]);
        expect(effects).toEqual([{ type: 'broadcast' }]);
      });

      it.each<[string, SessionCommand]>([
        ['sent', sendGuess('tok-1', 'title', 'Track t1')],
        ['passed', passGuess('tok-1', 'title')],
      ])('refuses a second Send or Pass on a field the Player %s: it is locked', (_, first) => {
        const locked = decide(playing(), first, 5_000).state;

        for (const second of [sendGuess('tok-1', 'title', 'Other'), passGuess('tok-1', 'title')]) {
          const { state, effects, refusal } = decide(locked, second, 6_000);

          expect(state).toBe(locked);
          expect(effects).toEqual([]);
          expect(refusal).toBe('locked');
        }
      });

      it('lets the Player send or pass the other field once one is locked', () => {
        const titleSent = decide(playing(), sendGuess('tok-1', 'title', 'Track t1'), 5_000).state;

        const { state, refusal } = decide(titleSent, passGuess('tok-1', 'artist'), 6_000);

        expect(refusal).toBeUndefined();
        expect(state.round?.guesses.map(({ field, guess }) => [field, guess.status])).toEqual([
          ['title', 'sent'],
          ['artist', 'passed'],
        ]);
      });

      it.each<[string, () => SessionState]>([
        ['in Joining, before the first Round', () => ready()],
        ['before the track plays: guessing opens with the first note', () => starting()],
        ['at the Reveal', () => decide(playing(), { type: 'endRound' }, 10_000).state],
      ])('refuses a Guess %s', (_, before) => {
        const closed = before();

        for (const command of [
          sendGuess('tok-1', 'title', 'Track t1'),
          passGuess('tok-1', 'artist'),
        ]) {
          const { state, effects, refusal } = decide(closed, command, 12_000);

          expect(state).toBe(closed);
          expect(effects).toEqual([]);
          expect(refusal).toBe('guessingClosed');
        }
      });

      it('refuses a Guess that arrives once the timer ran out, before its timeout is handled', () => {
        const before = playing(); // ends at 33.4 s
        const { state, refusal } = decide(before, passGuess('tok-1', 'title'), 33_400);

        expect(state).toBe(before);
        expect(refusal).toBe('guessingClosed');
        expect(decide(before, passGuess('tok-1', 'title'), 33_399).refusal).toBeUndefined();
      });

      it('refuses a Guess from a Player who joined during the Round: they play from the next one', () => {
        const before = decide(playing(), join('Carol', 'tok-3'), 4_000).state;
        const { state, effects, refusal } = decide(before, passGuess('tok-3', 'title'), 5_000);

        expect(state).toBe(before);
        expect(effects).toEqual([]);
        expect(refusal).toBe('notInRound');
      });

      it('refuses a Guess from a token that is no Player’s', () => {
        const before = playing();
        const { state, effects, refusal } = decide(before, passGuess('tok-x', 'title'), 5_000);

        expect(state).toBe(before);
        expect(effects).toEqual([]);
        expect(refusal).toBe('notJoined');
      });
    });

    describe('ending once everyone has finished', () => {
      /** Plays each `[now, command]` into the Round in order. */
      const play = (before: SessionState, ...timed: [number, SessionCommand][]) =>
        timed.reduce((state, [now, command]) => decide(state, command, now).state, before);
      const disconnect = (token: PlayerToken): SessionCommand => ({
        type: 'playerDisconnected',
        token,
      });
      const reconnect = (token: PlayerToken): SessionCommand => ({
        type: 'playerConnected',
        token,
      });
      const graceEnded = (token: PlayerToken): SessionCommand => ({
        type: 'disconnectGraceEnded',
        token,
      });
      /** Alice (tok-1) has sent or passed both fields by 5.1 s; Bob (tok-2) has not. */
      const aliceFinished = () =>
        play(
          playing(),
          [5_000, passGuess('tok-1', 'title')],
          [5_100, passGuess('tok-1', 'artist')],
        );

      it('ends the Round and pauses the music as soon as the last Player finishes both fields', () => {
        const almost = play(
          playing(),
          [5_000, sendGuess('tok-1', 'title', 'Track t1')],
          [5_100, passGuess('tok-1', 'artist')],
          [5_200, passGuess('tok-2', 'title')],
        );
        expect(almost.phase).toBe('round');

        const { state, effects } = decide(almost, sendGuess('tok-2', 'artist', 'Band'), 6_000);

        expect(state.phase).toBe('reveal');
        expect(effects).toEqual([{ type: 'pauseAudio' }, { type: 'broadcast' }]);
        expect(state.round?.guesses.at(-1)).toMatchObject({ token: 'tok-2', receivedAt: 6_000 });
      });

      it('keeps the Round playing while a connected Player still has a field open', () => {
        const state = play(aliceFinished(), [5_200, passGuess('tok-2', 'title')]);

        expect(state.phase).toBe('round');
      });

      it('does not wait for a Player who joined during the Round', () => {
        const almost = play(
          aliceFinished(),
          [5_200, join('Carol', 'tok-3')],
          [5_300, passGuess('tok-2', 'title')],
        );

        expect(decide(almost, passGuess('tok-2', 'artist'), 6_000).state.phase).toBe('reveal');
      });

      it('still waits for a Player who went offline less than 10 s ago, and no longer after', () => {
        const almost = play(
          playing(),
          [5_000, disconnect('tok-2')],
          [5_100, passGuess('tok-1', 'title')],
        );

        expect(decide(almost, passGuess('tok-1', 'artist'), 14_999).state.phase).toBe('round');
        expect(decide(almost, passGuess('tok-1', 'artist'), 15_000).state.phase).toBe('reveal');
      });

      it('gives the last Player still guessing 10 s to come back when they go offline, then ends the Round', () => {
        const { state: offline, effects } = decide(aliceFinished(), disconnect('tok-2'), 6_000);

        expect(offline.phase).toBe('round');
        expect(snapshotFor(offline, 'host', CONTEXT).players).toContainEqual({
          nickname: 'Bob',
          color: '#1FE5FF',
          online: false,
          points: 0,
        });
        expect(effects).toEqual([
          { type: 'scheduleDisconnectGrace', token: 'tok-2', delayMs: 10_000 },
          { type: 'broadcast' },
        ]);

        const ended = decide(offline, graceEnded('tok-2'), 16_000);

        expect(ended.state.phase).toBe('reveal');
        expect(ended.effects).toEqual([{ type: 'pauseAudio' }, { type: 'broadcast' }]);
      });

      it('keeps waiting for a Player who comes back within their grace period', () => {
        const back = play(
          aliceFinished(),
          [6_000, disconnect('tok-2')],
          [8_000, reconnect('tok-2')],
        );

        const { state, effects } = decide(back, graceEnded('tok-2'), 16_000);

        expect(state).toBe(back);
        expect(effects).toEqual([]);
      });

      it('counts the grace period from a Player’s latest disconnect', () => {
        const dropped = play(
          aliceFinished(),
          [6_000, disconnect('tok-2')],
          [7_000, reconnect('tok-2')],
          [12_000, disconnect('tok-2')],
        );

        expect(decide(dropped, graceEnded('tok-2'), 16_000).state.phase).toBe('round');
        expect(decide(dropped, graceEnded('tok-2'), 22_000).state.phase).toBe('reveal');
      });

      it('ignores a grace period that ends outside a Round', () => {
        const offline = decide(aliceFinished(), disconnect('tok-2'), 6_000).state;
        const revealed = decide(offline, { type: 'endRound' }, 7_000).state;

        const { state, effects } = decide(revealed, graceEnded('tok-2'), 16_000);

        expect(state).toBe(revealed);
        expect(effects).toEqual([]);
      });

      it('keeps the Round playing while no Player taking part is connected: no one has finished', () => {
        const state = play(
          aliceFinished(),
          [6_000, disconnect('tok-1')],
          [6_000, disconnect('tok-2')],
          [16_000, graceEnded('tok-1')],
          [16_000, graceEnded('tok-2')],
        );

        expect(state.phase).toBe('round');
      });

      it('keeps the Round playing when Players drop one after another and no one is left connected', () => {
        const nobodyOnline = play(
          aliceFinished(),
          [6_000, disconnect('tok-2')],
          [7_000, disconnect('tok-1')],
        );

        expect(decide(nobodyOnline, graceEnded('tok-2'), 16_000).state.phase).toBe('round');
      });

      it('does not wait for a Player who went offline more than 10 s before the Round', () => {
        const offline = decide(ready(), disconnect('tok-2'), 2_500).state;
        const playingWithoutBob = play(
          offline,
          [12_500, { type: 'startRound' }],
          [12_600, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
          [13_000, passGuess('tok-1', 'title')],
        );

        expect(decide(playingWithoutBob, passGuess('tok-1', 'artist'), 13_100).state.phase).toBe(
          'reveal',
        );
      });

      it('waits out the grace period of a Player who went offline just before the Round', () => {
        const { state: offline, effects } = decide(ready(), disconnect('tok-2'), 2_500);
        expect(effects).toContainEqual({
          type: 'scheduleDisconnectGrace',
          token: 'tok-2',
          delayMs: 10_000,
        });
        const aliceDone = play(
          offline,
          [3_000, { type: 'startRound' }],
          [3_400, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
          [5_000, passGuess('tok-1', 'title')],
          [5_100, passGuess('tok-1', 'artist')],
        );
        expect(aliceDone.phase).toBe('round');

        expect(decide(aliceDone, graceEnded('tok-2'), 12_500).state.phase).toBe('reveal');
      });

      describe('what the Board counts as done', () => {
        const countsAt = (state: SessionState, now: number) =>
          snapshotFor(state, 'board', { ...CONTEXT, now }).counts;

        it('still counts a Player offline for less than 10 s among those the Round waits for, and no longer after', () => {
          const offline = play(aliceFinished(), [6_000, disconnect('tok-2')]);

          expect(countsAt(offline, 15_999)).toMatchObject({ waitedFor: 2, done: 1 });
          expect(countsAt(offline, 16_000)).toMatchObject({ waitedFor: 1, done: 1 });
        });

        it('does not count a Player who joined during the Round', () => {
          const withCarol = play(aliceFinished(), [5_200, join('Carol', 'tok-3')]);

          expect(countsAt(withCarol, 6_000)).toMatchObject({ waitedFor: 2, done: 1 });
        });

        it('ends the Round early with the Guess that makes every Player it waits for done', () => {
          const almost = play(aliceFinished(), [5_200, passGuess('tok-2', 'title')]);
          expect(countsAt(almost, 5_900)).toEqual({ roundCount: 10, waitedFor: 2, done: 1 });

          expect(decide(almost, passGuess('tok-2', 'artist'), 6_000).state.phase).toBe('reveal');
        });

        it('counts a Player done once both fields are sent or passed, whoever the Round waits for', () => {
          const offline = play(
            playing(),
            [5_000, disconnect('tok-2')],
            [5_100, passGuess('tok-1', 'title')],
            [15_000, graceEnded('tok-2')],
          );
          expect(countsAt(offline, 15_000)).toEqual({ roundCount: 10, waitedFor: 1, done: 0 });

          expect(decide(offline, passGuess('tok-1', 'artist'), 15_100).state.phase).toBe('reveal');
        });

        it('tells every Player Controller the same done counts as the Board, and nothing of the others’ Guesses', () => {
          const almost = play(
            playing(),
            [5_000, sendGuess('tok-1', 'title', 'Alice secret title')],
            [5_100, passGuess('tok-1', 'artist')],
            [5_200, passGuess('tok-2', 'title')],
          );
          const at = { ...CONTEXT, now: 5_900 };
          const board = snapshotFor(almost, 'board', at).counts;

          for (const token of ['tok-1', 'tok-2']) {
            const phone = snapshotFor(almost, 'play', at, token);
            expect(phone.counts).toEqual(board);
            expect(phone.counts).toMatchObject({ waitedFor: 2, done: 1 });
          }
          expect(JSON.stringify(snapshotFor(almost, 'play', at, 'tok-2'))).not.toContain(
            'Alice secret title',
          );
        });

        it('tells a Player Controller the Round stops waiting for an offline Player after 10 s', () => {
          const offline = play(aliceFinished(), [6_000, disconnect('tok-2')]);
          const phoneCounts = (now: number) =>
            snapshotFor(offline, 'play', { ...CONTEXT, now }, 'tok-1').counts;

          expect(phoneCounts(15_999)).toMatchObject({ waitedFor: 2, done: 1 });
          expect(phoneCounts(16_000)).toMatchObject({ waitedFor: 1, done: 1 });
        });

        it('tells the Board when an offline Player’s grace period ends and the Round stops waiting for them', () => {
          const offline = play(playing(), [6_000, disconnect('tok-2')]);

          const { state, effects } = decide(offline, graceEnded('tok-2'), 16_000);

          expect(state.phase).toBe('round');
          expect(effects).toEqual([{ type: 'broadcast' }]);
          expect(countsAt(state, 16_000)).toMatchObject({ waitedFor: 1, done: 0 });
        });
      });

      it('ends the Round when a Player who finished reconnects and no one else connected is still guessing', () => {
        const nobodyOnline = play(
          aliceFinished(),
          [6_000, disconnect('tok-1')],
          [6_000, disconnect('tok-2')],
          [16_000, graceEnded('tok-1')],
          [16_000, graceEnded('tok-2')],
        );

        expect(decide(nobodyOnline, reconnect('tok-1'), 17_000).state.phase).toBe('reveal');
      });
    });

    const draftGuess = (token: string, field: GuessField, text: string): SessionCommand => ({
      type: 'draftGuess',
      token,
      field,
      text,
    });

    describe('drafts and auto-submit', () => {
      it('keeps a draft and pushes it to the Player’s own Controller, so a reload restores it', () => {
        const { state, refusal, effects } = decide(
          playing(),
          draftGuess('tok-1', 'title', ' Trac '),
          5_000,
        );

        expect(refusal).toBeUndefined();
        expect(effects).toEqual([{ type: 'pushToPlayer', token: 'tok-1' }]);
        expect(snapshotFor(state, 'play', CONTEXT, 'tok-1').yourDrafts).toEqual({
          title: 'Trac',
          artist: '',
        });
      });

      it('shows no one else a Player’s draft before the Reveal', () => {
        const drafted = decide(playing(), draftGuess('tok-1', 'title', 'Alice-draft'), 5_000).state;
        const bob = snapshotFor(drafted, 'play', CONTEXT, 'tok-2');

        expect(bob.yourDrafts).toEqual({ title: '', artist: '' });
        for (const snapshot of [
          bob,
          snapshotFor(drafted, 'board', CONTEXT),
          snapshotFor(drafted, 'host', CONTEXT),
        ]) {
          expect(JSON.stringify(snapshot)).not.toContain('Alice-draft');
        }
      });

      it('carries no drafts outside a Round, nor for a Player not taking part', () => {
        const drafted = decide(playing(), draftGuess('tok-1', 'title', 'Track'), 5_000).state;
        const revealed = decide(drafted, { type: 'endRound' }, 6_000).state;
        const joinedLate = decide(drafted, join('Carol', 'tok-3'), 5_500).state;

        expect(snapshotFor(ready(), 'play', CONTEXT, 'tok-1').yourDrafts).toBeNull();
        expect(snapshotFor(revealed, 'play', CONTEXT, 'tok-1').yourDrafts).toBeNull();
        expect(snapshotFor(joinedLate, 'play', CONTEXT, 'tok-3').yourDrafts).toBeNull();
      });

      it.each<[string, SessionCommand, number]>([
        // The timeout is handled a little after the Round's end: the Guess is timed at the end.
        ['times out', { type: 'roundTimedOut', round: 1 }, 33_450],
        ['is ended early by the Host', { type: 'endRound' }, 20_000],
      ])(
        'submits each open field’s last draft, timed at the Round’s end, when the Round %s',
        (_, end, now) => {
          const drafted = [
            draftGuess('tok-1', 'title', 'Trac'),
            draftGuess('tok-1', 'title', 'Track t1'),
            draftGuess('tok-2', 'artist', 'Band'),
          ].reduce((state, command) => decide(state, command, 5_000).state, playing());

          const { state } = decide(drafted, end, now);
          const endedAt = Math.min(now, 33_400);

          expect(state.round?.guesses).toEqual([
            {
              token: 'tok-1',
              field: 'title',
              guess: { status: 'sent', text: 'Track t1' },
              receivedAt: endedAt,
              autoSubmitted: true,
            },
            {
              token: 'tok-2',
              field: 'artist',
              guess: { status: 'sent', text: 'Band' },
              receivedAt: endedAt,
              autoSubmitted: true,
            },
          ]);
        },
      );

      it('leaves a field the Player sent or passed as they made it', () => {
        const made = [
          draftGuess('tok-1', 'title', 'Track t1'),
          sendGuess('tok-1', 'title', 'Track t1 (live)'),
          draftGuess('tok-1', 'artist', 'Band'),
          passGuess('tok-1', 'artist'),
        ].reduce((state, command) => decide(state, command, 5_000).state, playing());

        const { state } = decide(made, { type: 'endRound' }, 20_000);

        expect(
          state.round?.guesses.map(({ field, guess, autoSubmitted }) => [
            field,
            guess,
            autoSubmitted,
          ]),
        ).toEqual([
          ['title', { status: 'sent', text: 'Track t1 (live)' }, false],
          ['artist', { status: 'passed' }, false],
        ]);
      });

      it('submits nothing for an empty draft, nor one the Player cleared', () => {
        const drafted = [
          draftGuess('tok-1', 'title', 'Track t1'),
          draftGuess('tok-1', 'title', ''),
          draftGuess('tok-2', 'title', '   '),
        ].reduce((state, command) => decide(state, command, 5_000).state, playing());

        const { state } = decide(drafted, { type: 'endRound' }, 20_000);

        expect(state.round?.guesses).toEqual([]);
      });

      it('refuses a draft for a field already locked', () => {
        const locked = decide(playing(), passGuess('tok-1', 'title'), 5_000).state;
        const { state, refusal } = decide(locked, draftGuess('tok-1', 'title', 'Track'), 6_000);

        expect(state).toBe(locked);
        expect(refusal).toBe('locked');
      });

      it.each<[string, () => SessionState]>([
        ['before the track plays', () => starting()],
        ['at the Reveal', () => decide(playing(), { type: 'endRound' }, 10_000).state],
      ])('refuses a draft %s: guessing is closed', (_, before) => {
        const closed = before();
        const { state, refusal } = decide(closed, draftGuess('tok-1', 'title', 'Track'), 12_000);

        expect(state).toBe(closed);
        expect(refusal).toBe('guessingClosed');
      });

      it('refuses a draft from a Player who joined during the Round', () => {
        const before = decide(playing(), join('Carol', 'tok-3'), 4_000).state;

        expect(decide(before, draftGuess('tok-3', 'title', 'Track'), 5_000).refusal).toBe(
          'notInRound',
        );
      });
    });

    describe('snapshots', () => {
      it('always shows the Host Console the current track', () => {
        const state = playing();
        const { id } = state.tracks[0];

        expect(snapshotFor(state, 'host', CONTEXT).round).toEqual({
          number: 1,
          roundEndsAt: 33_400,
          track: {
            id,
            title: `Track ${id}`,
            artists: ['Band', 'Guest'],
            coverUrl: `https://covers.example/${id}.jpg`,
          },
          guesses: [
            {
              nickname: 'Alice',
              guesses: { title: null, artist: null },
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
          ],
        });
      });

      /** The first Round, with Alice's Title sent and Artist passed, and Bob's Artist sent. */
      const guessed = () =>
        [
          sendGuess('tok-1', 'title', 'Alice title'),
          passGuess('tok-1', 'artist'),
          sendGuess('tok-2', 'artist', 'Bob artist'),
        ].reduce((state, command, index) => decide(state, command, 5_000 + index).state, playing());

      it('shows the Host Console each Player’s Guesses as they arrive, judging none before the Reveal', () => {
        expect(snapshotFor(guessed(), 'host', CONTEXT).round?.guesses).toEqual([
          {
            nickname: 'Alice',
            guesses: {
              title: { status: 'sent', text: 'Alice title' },
              artist: { status: 'passed' },
            },
            judgements: null,
            score: null,
            hostCalls: { title: false, artist: false },
          },
          {
            nickname: 'Bob',
            guesses: { title: null, artist: { status: 'sent', text: 'Bob artist' } },
            judgements: null,
            score: null,
            hostCalls: { title: false, artist: false },
          },
        ]);
      });

      it('lists only the Players taking part in the Round, not one who joined during it', () => {
        const state = decide(guessed(), join('Carol', 'tok-3'), 9_000).state;

        expect(snapshotFor(state, 'host', CONTEXT).round?.guesses.map((p) => p.nickname)).toEqual([
          'Alice',
          'Bob',
        ]);
        expect(snapshotFor(state, 'play', CONTEXT, 'tok-3').yourGuesses).toBeNull();
        const revealed = decide(state, { type: 'endRound' }, 10_000).state;
        expect(
          snapshotFor(revealed, 'board', CONTEXT).revealedGuesses?.map((p) => p.nickname),
        ).toEqual(['Alice', 'Bob']);
      });

      it('shows a Player only their own Guesses before the Reveal', () => {
        const alice = snapshotFor(guessed(), 'play', CONTEXT, 'tok-1');
        const bob = snapshotFor(guessed(), 'play', CONTEXT, 'tok-2');

        expect(alice.yourGuesses).toEqual({
          title: { status: 'sent', text: 'Alice title' },
          artist: { status: 'passed' },
        });
        expect(bob.yourGuesses).toEqual({
          title: null,
          artist: { status: 'sent', text: 'Bob artist' },
        });
        expect(alice.revealedGuesses).toBeNull();
        expect(JSON.stringify(alice)).not.toContain('Bob artist');
        expect(JSON.stringify(bob)).not.toContain('Alice title');
      });

      it('shows the Board no Guess before the Reveal', () => {
        const board = snapshotFor(guessed(), 'board', CONTEXT);

        expect(board.revealedGuesses).toBeNull();
        expect(JSON.stringify(board)).not.toMatch(/Alice title|Bob artist/);
      });

      it('shows the Board the race: which field each Player sent or passed, and how long after the Round opened', () => {
        // The track started playing at 3.4 s; the Guesses arrived at 5.0, 5.001 and 5.002 s.
        expect(snapshotFor(guessed(), 'board', CONTEXT).race).toEqual([
          {
            nickname: 'Alice',
            color: PLAYER_COLORS[0],
            online: true,
            marks: {
              title: { status: 'sent', elapsedMs: 1_600 },
              artist: { status: 'passed', elapsedMs: 1_601 },
            },
          },
          {
            nickname: 'Bob',
            color: PLAYER_COLORS[1],
            online: true,
            marks: { title: null, artist: { status: 'sent', elapsedMs: 1_602 } },
          },
        ]);
      });

      it('lists every Player in the race with open fields before the track plays', () => {
        expect(snapshotFor(starting(), 'board', CONTEXT).race).toEqual([
          {
            nickname: 'Alice',
            color: PLAYER_COLORS[0],
            online: true,
            marks: { title: null, artist: null },
          },
          {
            nickname: 'Bob',
            color: PLAYER_COLORS[1],
            online: true,
            marks: { title: null, artist: null },
          },
        ]);
      });

      it('tells the Board which racing Players are offline, so it dims their cards', () => {
        const offline = decide(guessed(), { type: 'playerDisconnected', token: 'tok-2' }, 6_000);

        expect(
          snapshotFor(offline.state, 'board', CONTEXT).race?.map(({ nickname, online }) => ({
            nickname,
            online,
          })),
        ).toEqual([
          { nickname: 'Alice', online: true },
          { nickname: 'Bob', online: false },
        ]);
      });

      it('shows the Board no race outside a Round', () => {
        expect(snapshotFor(ready(), 'board', CONTEXT).race).toBeNull();
        const revealed = decide(guessed(), { type: 'endRound' }, 10_000).state;
        expect(snapshotFor(revealed, 'board', CONTEXT).race).toBeNull();
      });

      it('tells the Board the Round is 1 of 10 in a Session of ten tracks, even before the track plays', () => {
        expect(snapshotFor(starting(), 'board', CONTEXT).counts).toMatchObject({
          roundCount: 10,
        });
        expect(snapshotFor(playing(), 'board', CONTEXT).counts).toMatchObject({
          roundCount: 10,
        });
      });

      it('tells the Board how many Players the Round waits for and how many of them are done', () => {
        const board = (state: SessionState) =>
          snapshotFor(state, 'board', { ...CONTEXT, now: 6_000 }).counts;
        expect(board(playing())).toMatchObject({ waitedFor: 2, done: 0 });
        // Bob has sent his artist but not his title: not done yet.
        expect(board(guessed())).toMatchObject({ waitedFor: 2, done: 1 });
      });

      it('shows the Board no Round counts outside a Round', () => {
        expect(snapshotFor(ready(), 'board', CONTEXT).counts).toBeNull();
        const revealed = decide(guessed(), { type: 'endRound' }, 10_000).state;
        expect(snapshotFor(revealed, 'board', CONTEXT).counts).toBeNull();
      });

      it('shows a Player who has not joined no Guesses', () => {
        expect(snapshotFor(guessed(), 'play', CONTEXT).yourGuesses).toBeNull();
      });

      it.each(['board', 'play'] as const)(
        'lists every Player’s Guesses on the %s at the Reveal, in join order',
        (display) => {
          const state = decide(guessed(), { type: 'endRound' }, 10_000).state;

          expect(snapshotFor(state, display, CONTEXT, 'tok-1').revealedGuesses).toMatchObject([
            {
              nickname: 'Alice',
              guesses: {
                title: { status: 'sent', text: 'Alice title' },
                artist: { status: 'passed' },
              },
            },
            {
              nickname: 'Bob',
              guesses: { title: null, artist: { status: 'sent', text: 'Bob artist' } },
            },
          ]);
        },
      );

      it.each(['host', 'board', 'play'] as const)(
        'marks each Guess on the %s right, wrong or passed at the Reveal',
        (display) => {
          const { id } = playing().tracks[0];
          const state = [
            sendGuess('tok-1', 'title', `track ${id}`),
            passGuess('tok-1', 'artist'),
            sendGuess('tok-2', 'artist', 'Someone else'),
            { type: 'endRound' } as const,
          ].reduce(
            (state, command, index) => decide(state, command, 5_000 + index).state,
            playing(),
          );
          const snapshot = snapshotFor(state, display, CONTEXT, 'tok-1');
          const everyone =
            'revealedGuesses' in snapshot ? snapshot.revealedGuesses : snapshot.round?.guesses;

          expect(everyone?.map(({ nickname, judgements }) => [nickname, judgements])).toEqual([
            ['Alice', { title: 'right', artist: 'passed' }],
            ['Bob', { title: 'passed', artist: 'wrong' }],
          ]);
        },
      );

      it('gives each revealed row on the Board the Player’s neon color', () => {
        const state = decide(guessed(), { type: 'endRound' }, 10_000).state;

        expect(
          snapshotFor(state, 'board', CONTEXT).revealedGuesses?.map(({ nickname, color }) => [
            nickname,
            color,
          ]),
        ).toEqual([
          ['Alice', PLAYER_COLORS[0]],
          ['Bob', PLAYER_COLORS[1]],
        ]);
      });

      it.each(['board', 'play'] as const)(
        'shows the %s the countdown and nothing of the track before the Reveal',
        (display) => {
          const state = playing();
          const snapshot = snapshotFor(state, display, CONTEXT, 'tok-1');
          const { id, title } = state.tracks[0];

          expect(snapshot.round).toEqual({ number: 1, roundEndsAt: 33_400 });
          expect(snapshot.reveal).toBeNull();
          expect(JSON.stringify(snapshot)).not.toMatch(new RegExp(`${id}|${title}|Band|Guest`));
        },
      );

      it.each(['board', 'play'] as const)(
        'shows the %s the cover, title and every credited artist at the Reveal',
        (display) => {
          const state = decide(playing(), { type: 'endRound' }, 10_000).state;
          const { id } = state.tracks[0];

          expect(snapshotFor(state, display, CONTEXT, 'tok-1').reveal).toEqual({
            title: `Track ${id}`,
            artists: ['Band', 'Guest'],
            coverUrl: `https://covers.example/${id}.jpg`,
          });
        },
      );
    });
  });

  describe('judging Guesses at the Reveal', () => {
    /** A Session whose one track is `title` by `artists`, with Alice (tok-1) in its first Round, playing. */
    function playingTrack(title: string, artists: string[]): SessionState {
      const only: LoadedPlaylist = {
        id: 'one',
        name: 'One',
        items: [
          {
            kind: 'track',
            playable: true,
            track: { id: 'only', title, artists, durationMs: 200_000, coverUrl: null },
          },
        ],
      };
      const commands: SessionCommand[] = [
        { type: 'startSession' },
        { type: 'joinSession', nickname: 'Alice', token: 'tok-1' },
        { type: 'startRound' },
        { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK },
      ];
      return commands.reduce(
        (state, command, index) => decide(state, command, 1_000 * (index + 1)).state,
        loaded(only),
      );
    }

    /** How Alice's Guess of `text` for `field` is judged at the Reveal of `title` by `artists`. */
    function judged(field: GuessField, text: string, title: string, artists = ['Band']) {
      const sent = decide(
        playingTrack(title, artists),
        { type: 'sendGuess', token: 'tok-1', field, text },
        5_000,
      ).state;
      const revealed = decide(sent, { type: 'endRound' }, 6_000).state;
      return snapshotFor(revealed, 'host', CONTEXT).round?.guesses[0].judgements?.[field];
    }

    /** The credited artists of "Stay", so its "feat. Justin Bieber" is a credit. */
    const STAY_ARTISTS = ['The Kid LAROI', 'Justin Bieber'];

    it.each<[string, string, string, string[]?]>([
      ['Hey Jude', 'Hey Jude', 'right'],
      ['Yesterday', 'Hey Jude', 'wrong'],
      // Case, accents, punctuation, `&` and a leading "The"
      ['HEY JUDE', 'Hey Jude', 'right'],
      ['deja vu', 'Déjà Vu', 'right'],
      ['dont stop me now', "Don't Stop Me Now!", 'right'],
      ['  hey   jude ', 'Hey Jude', 'right'],
      ['Love and Theft', 'Love & Theft', 'right'],
      ['Love & Theft', 'Love and Theft', 'right'],
      ['Final Countdown', 'The Final Countdown', 'right'],
      ['The Final Countdown', 'Final Countdown', 'right'],
      // ø, æ, ß, œ, ł and đ fold to o, ae, ss, oe, l and d, in either case
      ['Smorrebrod', 'Smørrebrød', 'right'],
      ['AETHER', 'Æther', 'right'],
      ['Strasse', 'Straße', 'right'],
      ['Straße', 'Strasse', 'right'],
      ['Coeur', 'Cœur', 'right'],
      ['OEUVRE', 'Œuvre', 'right'],
      // Only Latin accents fold: marks that change a letter in other scripts are kept
      ['カ', 'ガ', 'wrong'],
      ['ガ', 'ガ', 'right'],
      ['カ\u3099', 'ガ', 'right'],
      ['नमसत', 'नमस्ते', 'wrong'],
      // …but emoji variation selectors and keycaps are not letters' marks
      ['Love', 'Love \u2764\uFE0F', 'right'],
      ['1', '1\uFE0F\u20E3', 'right'],
      // Brackets and dash suffixes: ` - …`, ` – …` and ` — …` (#82)
      ['Hey Jude', 'Hey Jude (Remastered 2015)', 'right'],
      ['Hey Jude Remastered 2015', 'Hey Jude (Remastered 2015)', 'right'],
      ['Hey Jude', 'Hey Jude [Live]', 'right'],
      ['Hey Jude', 'Hey Jude - Remastered 2009', 'right'],
      ['Hey Jude', 'Hey Jude - 2015 Remaster (Live)', 'right'],
      ['Stay', 'Stay (feat. Justin Bieber)', 'right'],
      ['Stay', 'Stay feat. Justin Bieber', 'right', STAY_ARTISTS],
      ['Stay', 'Stay ft. Justin Bieber', 'right', STAY_ARTISTS],
      ['Stay', 'Stay featuring Justin Bieber', 'right', STAY_ARTISTS],
      ['Remastered 2015', 'Hey Jude (Remastered 2015)', 'wrong'],
      ['Intro', '(Intro)', 'right'],
      ['Hey', 'Hey-Ya', 'wrong'],
      ['Hey Jude', 'Hey Jude – Live', 'right'],
      ['Hey Jude', 'Hey Jude — Live', 'right'],
      ['Live', 'Hey Jude – Live', 'wrong'],
      ['Hey', 'Hey–Ya', 'wrong'],
      // The Guess's own brackets and dash suffixes are stripped too
      ['Hey Jude (Live)', 'Hey Jude', 'right'],
      ['Hey Jude [Demo]', 'Hey Jude', 'right'],
      ['Hey Jude - Remastered', 'Hey Jude', 'right'],
      ['Hey Jude – Live', 'Hey Jude', 'right'],
      ['Stay feat. Justin Bieber', 'Stay', 'right', STAY_ARTISTS],
      ['Hey Jude (Live)', 'Hey Jude (Remastered 2015)', 'right'],
      ['(Live)', 'Hey Jude', 'wrong'],
      ['Yesterday (Hey Jude)', 'Hey Jude', 'wrong'],
      // Typos: 0 edits up to 3 characters, 1 up to 8, 2 above, counted on the answer
      ['Ab', 'Abc', 'wrong'],
      ['Abd', 'Abc', 'wrong'],
      ['Hellp', 'Hello', 'right'],
      ['Helo', 'Hello', 'right'],
      ['Heloo', 'Hello', 'right'],
      ['Hallo!!', 'Hello', 'right'],
      ['Halo', 'Hello', 'wrong'],
      ['dejavu', 'Déjà Vu', 'right'],
      ['Yesterdai', 'Yesterday', 'right'],
      ['Yestrdai', 'Yesterday', 'right'],
      ['Yestrdi', 'Yesterday', 'wrong'],
      ['Imagne', 'Imagine', 'right'],
      ['Imagn', 'Imagine', 'wrong'],
      ['Hey Jdue', 'Hey Jude (Remastered 2015)', 'right'],
      // An answer of symbols alone, which normalization empties, is matched exactly, bar brackets
      ['!!!', '(!!!)', 'right'],
      ['!!', '(!!!)', 'wrong'],
      ['!!!', '!!! (Remastered)', 'right'],
      // An unbracketed credit is stripped only when a credited artist follows it
      ['Welcome to', 'Welcome to Ft. Lauderdale', 'wrong'],
      ['Welcome to Ft. Lauderdale', 'Welcome to Ft. Lauderdale', 'right'],
      ['Small', 'Small Feat Indeed', 'wrong'],
      ['Stay', 'Stay feat. Justin Bieber & Ed Sheeran', 'right', STAY_ARTISTS],
      ['Stay', 'Stay feat. Justin Bieber', 'wrong', ['Band']],
      ['Stay', 'Stay feat. Jayhawks', 'wrong', ['Jay']],
      ['Welcome to', 'Welcome to Ft. Lauderdale', 'wrong', ['!!!']],
    ])('judges the Title %j for the track %j %s', (text, title, expected, artists) => {
      expect(judged('title', text, title, artists)).toBe(expected);
    });

    it.each<[string, string[], string]>([
      ['Daft Punk', ['Daft Punk'], 'right'],
      ['Justice', ['Daft Punk'], 'wrong'],
      // Any one credited artist counts
      ['Pharrell Williams', ['Daft Punk', 'Pharrell Williams'], 'right'],
      ['Daft Punk', ['Daft Punk', 'Pharrell Williams'], 'right'],
      ['Nile Rodgers', ['Daft Punk', 'Pharrell Williams'], 'wrong'],
      // Normalization: case, accents, punctuation, `&` and a leading "The"
      ['beyonce', ['Beyoncé'], 'right'],
      ['Beatles', ['The Beatles'], 'right'],
      ['Simon and Garfunkel', ['Simon & Garfunkel'], 'right'],
      ['ACDC', ['AC/DC'], 'right'],
      ['MO', ['MØ'], 'right'],
      ['Sigur Ros', ['Sigur Rós'], 'right'],
      ['Royksopp', ['Röyksopp'], 'right'],
      ['Mo', ['Mæ'], 'wrong'],
      ['Lodz', ['Łódź'], 'right'],
      ['Dje', ['Đje'], 'right'],
      // Hangul is compared and measured in syllables, not jamo
      ['방탄소년단', ['방탄소년단'], 'right'],
      ['방탄소년', ['방탄소년단'], 'right'],
      ['방탄소', ['방탄소년단'], 'wrong'],
      // Typos, by the length of the credited artist
      ['Daft Pnuk', ['Daft Punk'], 'right'],
      ['Draft Punks', ['Daft Punk'], 'right'],
      ['Adel', ['Adele'], 'right'],
      ['Mus', ['Muse'], 'right'],
      ['Mu', ['Muse'], 'wrong'],
      ['ABA', ['ABBA'], 'right'],
      ['Sai', ['Sia'], 'wrong'],
      // An artist of symbols alone, which normalization empties, is matched exactly, bar brackets
      ['!!!', ['!!!'], 'right'],
      ['(!!!)', ['!!!'], 'right'],
      ['???', ['!!!'], 'wrong'],
      ['', ['!!!'], 'wrong'],
      ['()', ['!!!'], 'wrong'],
    ])('judges the Artist %j for a track by %j %s', (text, artists, expected) => {
      expect(judged('artist', text, 'Any title', artists)).toBe(expected);
    });
  });

  describe('scoring at the Reveal', () => {
    /** A Guess step: Send `text`, Pass (`null`), or only Draft `text` for auto-submit. */
    type Step = [token: string, field: GuessField, text: string | null, draft?: 'draft'];

    /**
     * A Session whose one track is "Hey Jude" by The Beatles, with Alice (tok-1), Bob (tok-2) and
     * Carol (tok-3) in its first Round, playing from 4 s.
     */
    function playingHeyJude(): SessionState {
      const only: LoadedPlaylist = {
        id: 'one',
        name: 'One',
        items: [
          {
            kind: 'track',
            playable: true,
            track: {
              id: 'only',
              title: 'Hey Jude',
              artists: ['The Beatles'],
              durationMs: 200_000,
              coverUrl: null,
            },
          },
        ],
      };
      const commands: SessionCommand[] = [
        { type: 'startSession' },
        { type: 'joinSession', nickname: 'Alice', token: 'tok-1' },
        { type: 'joinSession', nickname: 'Bob', token: 'tok-2' },
        { type: 'joinSession', nickname: 'Carol', token: 'tok-3' },
        { type: 'startRound' },
        { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK },
      ];
      return commands.reduce(
        (state, command, index) => decide(state, command, 1_000 * (index + 1)).state,
        loaded(only),
      );
    }

    /** Plays `steps` one second apart from 10 s, then the Host ends the Round. */
    function revealedAfter(steps: Step[]): SessionState {
      const commands = steps.map(([token, field, text, draft]): SessionCommand => {
        if (text === null) return { type: 'passGuess', token, field };
        return draft
          ? { type: 'draftGuess', token, field, text }
          : { type: 'sendGuess', token, field, text };
      });
      return [...commands, { type: 'endRound' } as const].reduce(
        (state, command, index) => decide(state, command, 10_000 + 1_000 * index).state,
        playingHeyJude(),
      );
    }

    /** Each Player's Round score at the Reveal, as the Host Console shows it. */
    function scores(steps: Step[]) {
      return snapshotFor(revealedAfter(steps), 'host', CONTEXT).round?.guesses.map(
        ({ nickname, score }) => [nickname, score],
      );
    }

    const points = (steps: Step[]) =>
      Object.fromEntries(
        (scores(steps) ?? []).map(([nickname, score]) => [
          nickname,
          typeof score === 'object' ? score?.points : null,
        ]),
      );

    it.each<[string, Step[], Record<string, number>]>([
      ['no Guess scores nothing', [], { Alice: 0, Bob: 0, Carol: 0 }],
      [
        'the first right Guess earns +2',
        [['tok-1', 'title', 'Hey Jude']],
        { Alice: 3, Bob: 0, Carol: 0 },
      ],
      [
        'the second right Guess earns +1, the third none',
        [
          ['tok-2', 'title', 'hey jude'],
          ['tok-3', 'title', 'Hey Jdue'],
          ['tok-1', 'title', 'Hey Jude'],
        ],
        { Alice: 1, Bob: 3, Carol: 2 },
      ],
      [
        'a wrong or passed Guess scores nothing and takes no bonus',
        [
          ['tok-1', 'title', 'Yesterday'],
          ['tok-2', 'title', null],
          ['tok-3', 'title', 'Hey Jude'],
        ],
        { Alice: 0, Bob: 0, Carol: 3 },
      ],
      [
        'each field ranks its own speed bonus',
        [
          ['tok-1', 'title', 'Hey Jude'],
          ['tok-2', 'artist', 'Beatles'],
          ['tok-2', 'title', 'Hey Jude'],
          ['tok-1', 'artist', 'The Beatles'],
        ],
        { Alice: 5, Bob: 5, Carol: 0 },
      ],
      [
        'both fields first earns 6',
        [
          ['tok-1', 'title', 'Hey Jude'],
          ['tok-1', 'artist', 'The Beatles'],
        ],
        { Alice: 6, Bob: 0, Carol: 0 },
      ],
      [
        'an auto-submitted right Guess scores the point but no bonus',
        [['tok-1', 'title', 'Hey Jude', 'draft']],
        { Alice: 1, Bob: 0, Carol: 0 },
      ],
      [
        'an auto-submitted right Guess never takes the second bonus',
        [
          ['tok-1', 'title', 'Hey Jude', 'draft'],
          ['tok-2', 'title', 'Hey Jude', 'draft'],
          ['tok-3', 'title', 'Hey Jude'],
        ],
        { Alice: 1, Bob: 1, Carol: 3 },
      ],
      [
        'an auto-submitted wrong Guess scores nothing',
        [['tok-1', 'title', 'Yesterday', 'draft']],
        { Alice: 0, Bob: 0, Carol: 0 },
      ],
    ])('scores the Round: %s', (_, steps, expected) => {
      expect(points(steps)).toEqual(expected);
    });

    it.each<[string, Step[], number, string]>([
      [
        'both fields first',
        [
          ['tok-1', 'title', 'Hey Jude'],
          ['tok-1', 'artist', 'Beatles'],
        ],
        6,
        'perfect',
      ],
      [
        'one field first and one second',
        [
          ['tok-1', 'title', 'Hey Jude'],
          ['tok-2', 'artist', 'Beatles'],
          ['tok-1', 'artist', 'Beatles'],
        ],
        5,
        'perfect',
      ],
      [
        'one field first and one auto-submitted',
        [
          ['tok-1', 'title', 'Hey Jude'],
          ['tok-1', 'artist', 'Beatles', 'draft'],
        ],
        4,
        'perfect',
      ],
      ['one field first', [['tok-1', 'title', 'Hey Jude']], 3, 'great'],
      [
        'one field second',
        [
          ['tok-2', 'title', 'Hey Jude'],
          ['tok-1', 'title', 'Hey Jude'],
        ],
        2,
        'good',
      ],
      ['one field auto-submitted', [['tok-1', 'title', 'Hey Jude', 'draft']], 1, 'good'],
      ['nothing right', [['tok-1', 'title', 'Yesterday']], 0, 'missed'],
    ])('grades Alice’s %s', (_, steps, expectedPoints, grade) => {
      const alice = snapshotFor(revealedAfter(steps), 'host', CONTEXT).round?.guesses[0].score;

      expect(alice?.points).toBe(expectedPoints);
      expect(alice?.grade).toBe(grade);
    });

    it.each(['board', 'play'] as const)(
      'shows the %s every Player’s score at the Reveal',
      (display) => {
        const state = revealedAfter([['tok-1', 'title', 'Hey Jude']]);
        const snapshot = snapshotFor(state, display, CONTEXT, 'tok-1');

        expect(
          snapshot.revealedGuesses?.map(({ nickname, score }) => [nickname, score?.points]),
        ).toEqual([
          ['Alice', 3],
          ['Bob', 0],
          ['Carol', 0],
        ]);
      },
    );

    it('shows each Player the points each of their own fields earned, which add up to the Round’s', () => {
      const state = revealedAfter([
        ['tok-2', 'artist', 'Beatles'],
        ['tok-1', 'title', 'Hey Jude'],
        ['tok-1', 'artist', 'The Beatles'],
        ['tok-3', 'title', 'Yesterday'],
      ]);

      expect(snapshotFor(state, 'play', CONTEXT, 'tok-1').yourRoundScore).toEqual({
        points: 5,
        grade: 'perfect',
        fieldPoints: { title: 3, artist: 2 },
      });
      expect(snapshotFor(state, 'play', CONTEXT, 'tok-3').yourRoundScore).toEqual({
        points: 0,
        grade: 'missed',
        fieldPoints: { title: 0, artist: 0 },
      });
    });

    it('keeps each Player’s field points off every other display and out of the other Players’ scores', () => {
      const state = revealedAfter([['tok-1', 'title', 'Hey Jude']]);
      const bobsPhone = snapshotFor(state, 'play', CONTEXT, 'tok-2');

      expect(bobsPhone.yourRoundScore?.fieldPoints).toEqual({ title: 0, artist: 0 });
      expect(JSON.stringify(bobsPhone.revealedGuesses)).not.toContain('fieldPoints');
      expect(JSON.stringify(snapshotFor(state, 'board', CONTEXT))).not.toContain('fieldPoints');
      expect(JSON.stringify(snapshotFor(state, 'host', CONTEXT))).not.toContain('fieldPoints');
    });

    it('gives a Player no Round score before the Reveal, nor when they took no part in the Round', () => {
      expect(snapshotFor(playingHeyJude(), 'play', CONTEXT, 'tok-1').yourRoundScore).toBeNull();
      const joinedLate = decide(
        revealedAfter([]),
        { type: 'joinSession', nickname: 'Dave', token: 'tok-4' },
        30_000,
      ).state;
      expect(snapshotFor(joinedLate, 'play', CONTEXT, 'tok-4').yourRoundScore).toBeNull();
    });

    /** Bob first on the Title, Alice second, Carol nothing: Bob 3, Alice 2, Carol 0. */
    const ranked = (): Step[] => [
      ['tok-2', 'title', 'Hey Jude'],
      ['tok-1', 'title', 'Hey Jude'],
    ];

    it('shows the Board the standings at the Reveal, most points first', () => {
      expect(snapshotFor(revealedAfter(ranked()), 'board', CONTEXT).standings).toEqual([
        { nickname: 'Bob', color: PLAYER_COLORS[1], points: 3, rank: 1, isNew: false },
        { nickname: 'Alice', color: PLAYER_COLORS[0], points: 2, rank: 2, isNew: false },
        { nickname: 'Carol', color: PLAYER_COLORS[2], points: 0, rank: 3, isNew: false },
      ]);
    });

    it('ranks Players with as many points together, in join order', () => {
      const state = revealedAfter([
        ['tok-3', 'title', 'Hey Jude'],
        ['tok-2', 'artist', 'Beatles'],
      ]);

      expect(
        snapshotFor(state, 'board', CONTEXT).standings?.map(({ nickname, rank }) => [
          nickname,
          rank,
        ]),
      ).toEqual([
        ['Bob', 1],
        ['Carol', 1],
        ['Alice', 3],
      ]);
    });

    it('shows the Board no standings before the Reveal', () => {
      expect(snapshotFor(playingHeyJude(), 'board', CONTEXT).standings).toBeNull();
    });

    it('shows each Player their own points and rank at the Reveal', () => {
      const state = revealedAfter(ranked());

      expect(snapshotFor(state, 'play', CONTEXT, 'tok-1').yourStanding).toEqual({
        points: 2,
        rank: 2,
        playerCount: 3,
      });
      expect(snapshotFor(state, 'play', CONTEXT, 'tok-2').yourStanding).toEqual({
        points: 3,
        rank: 1,
        playerCount: 3,
      });
      expect(snapshotFor(playingHeyJude(), 'play', CONTEXT, 'tok-1').yourStanding).toBeNull();
    });

    it('shows a Player Controller no done counts outside a Round', () => {
      expect(snapshotFor(revealedAfter(ranked()), 'play', CONTEXT, 'tok-1').counts).toBeNull();
    });

    it('shows the Host Console every Player’s points in the Session', () => {
      expect(
        snapshotFor(revealedAfter(ranked()), 'host', CONTEXT).players.map(
          ({ nickname, points }) => [nickname, points],
        ),
      ).toEqual([
        ['Alice', 2],
        ['Bob', 3],
        ['Carol', 0],
      ]);
    });
  });

  describe('the next Round', () => {
    /** Alice (tok-1) and Bob (tok-2) in a Session of `playlist`, its first Round playing from 3.4 s. */
    function firstRoundPlaying(playlist: LoadedPlaylist = TEN): SessionState {
      const commands: [number, SessionCommand][] = [
        [1_000, { type: 'startSession' }],
        [2_000, { type: 'joinSession', nickname: 'Alice', token: 'tok-1' }],
        [2_100, { type: 'joinSession', nickname: 'Bob', token: 'tok-2' }],
        [3_000, { type: 'startRound' }],
        [3_400, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
      ];
      return commands.reduce(
        (state, [now, command]) => decide(state, command, now).state,
        loaded(playlist),
      );
    }

    /** The first Round revealed at 20 s, after Alice sent her title and drafted her artist. */
    function firstRevealed(playlist: LoadedPlaylist = TEN): SessionState {
      const commands: [number, SessionCommand][] = [
        [10_000, { type: 'sendGuess', token: 'tok-1', field: 'title', text: 'Track t1' }],
        [11_000, { type: 'draftGuess', token: 'tok-1', field: 'artist', text: 'Band' }],
        [20_000, { type: 'endRound' }],
      ];
      return commands.reduce(
        (state, [now, command]) => decide(state, command, now).state,
        firstRoundPlaying(playlist),
      );
    }

    it('shows each Player their Session points during the next Round, where they have no standing', () => {
      const revealed = firstRevealed();
      const won = snapshotFor(revealed, 'play', CONTEXT, 'tok-1').yourStanding?.points;
      expect(won).toBeGreaterThan(0);

      const next = decide(revealed, { type: 'startRound' }, 30_000).state;

      expect(snapshotFor(next, 'play', CONTEXT, 'tok-1').you?.points).toBe(won);
      expect(snapshotFor(next, 'play', CONTEXT, 'tok-1').yourStanding).toBeNull();
      expect(snapshotFor(next, 'play', CONTEXT, 'tok-2').you?.points).toBe(0);
    });

    it('plays the next shuffled track with fresh, unlocked fields when the Host starts a Round from the Reveal', () => {
      const before = firstRevealed();
      const { state, effects } = decide(before, { type: 'startRound' }, 30_000);

      expect(state.phase).toBe('round');
      expect(effects).toEqual([
        { type: 'playTrack', round: 2, trackId: before.tracks[1].id, offsetMs: 0 },
        { type: 'schedulePlaybackTimeout', round: 2, trackId: before.tracks[1].id, delayMs: 5_000 },
        { type: 'broadcast' },
      ]);
      const playing = decide(
        state,
        { type: 'trackPlaying', round: 2, trackId: CURRENT_TRACK },
        30_400,
      ).state;
      expect(snapshotFor(playing, 'play', CONTEXT, 'tok-1')).toMatchObject({
        round: { number: 2, roundEndsAt: 60_400 },
        yourGuesses: { title: null, artist: null },
        yourDrafts: { title: '', artist: '' },
      });
      expect(
        decide(playing, { type: 'sendGuess', token: 'tok-1', field: 'title', text: 'x' }, 31_000)
          .refusal,
      ).toBeUndefined();
    });

    it('refuses another Round once every track of the Playlist has played, and stays on the last Reveal', () => {
      const one: LoadedPlaylist = { id: 'one', name: 'One', items: [playable('t1')] };
      const before = firstRevealed(one);
      const { state, effects, refusal } = decide(before, { type: 'startRound' }, 30_000);

      expect(state).toBe(before);
      expect(effects).toEqual([]);
      expect(refusal).toBe('noTracksLeft');
    });

    it('tells the Host Console how many tracks are left to play', () => {
      expect(snapshotFor(loaded(TEN), 'host', CONTEXT).tracksLeft).toBe(0);
      expect(snapshotFor(firstRoundPlaying(), 'host', CONTEXT).tracksLeft).toBe(9);
      expect(snapshotFor(firstRevealed(PARTY), 'host', CONTEXT).tracksLeft).toBe(2);
    });

    it('tells each Player Controller how many tracks are left: none at the last Reveal', () => {
      const one: LoadedPlaylist = { id: 'one', name: 'One', items: [playable('t1')] };

      expect(snapshotFor(firstRevealed(PARTY), 'play', CONTEXT, 'tok-1').tracksLeft).toBe(2);
      expect(snapshotFor(firstRevealed(one), 'play', CONTEXT, 'tok-1').tracksLeft).toBe(0);
    });

    it('ends a Round when its track ends, as if its 30 s had run out', () => {
      const short: LoadedPlaylist = {
        id: 'short',
        name: 'Short',
        items: [{ kind: 'track', playable: true, track: { ...track('t1'), durationMs: 25_000 } }],
      };
      const playing = firstRoundPlaying(short);
      expect(snapshotFor(playing, 'board', CONTEXT).round?.roundEndsAt).toBe(28_400);

      const { state, effects } = decide(playing, { type: 'roundTimedOut', round: 1 }, 28_400);
      expect(state.phase).toBe('reveal');
      expect(effects).toEqual([{ type: 'pauseAudio' }, { type: 'broadcast' }]);
    });

    describe('up next', () => {
      const upNext = (state: SessionState) => snapshotFor(state, 'host', CONTEXT).upNext;

      it('shows the Host Console the next track between Rounds, and none while one plays', () => {
        const joining = decide(loaded(TEN), { type: 'startSession' }, 1_000).state;
        const revealed = firstRevealed();
        const [first, second] = revealed.tracks;

        expect(upNext(joining)).toEqual({
          id: first.id,
          title: first.title,
          artists: first.artists,
          coverUrl: first.coverUrl,
        });
        expect(upNext(firstRoundPlaying())).toBeNull();
        expect(upNext(revealed)).toMatchObject({ id: second.id, title: second.title });
      });

      it('shows no next track in Setup, nor once every track has played', () => {
        const one: LoadedPlaylist = { id: 'one', name: 'One', items: [playable('t1')] };
        expect(upNext(loaded(TEN))).toBeNull();
        expect(upNext(firstRevealed(one))).toBeNull();
      });

      it('skips the next track at the Reveal: it never becomes a Round, and the one after it is up next', () => {
        const revealed = firstRevealed();
        const [, second, third, fourth] = revealed.tracks;

        const skipped = decide(revealed, { type: 'skipTrack', trackId: second.id }, 25_000);
        expect(skipped.effects).toEqual([{ type: 'broadcast' }]);
        expect(skipped.state.phase).toBe('reveal');
        expect(upNext(skipped.state)?.id).toBe(third.id);
        expect(snapshotFor(skipped.state, 'host', CONTEXT).tracksLeft).toBe(8);

        const { state, effects } = decide(skipped.state, { type: 'startRound' }, 30_000);
        expect(effects).toContainEqual({
          type: 'playTrack',
          round: 2,
          trackId: third.id,
          offsetMs: 0,
        });
        expect(snapshotFor(state, 'host', CONTEXT).round).toMatchObject({
          number: 2,
          track: { title: third.title },
        });
        const revealedAgain = decide(state, { type: 'endRound' }, 40_000).state;
        expect(upNext(revealedAgain)?.id).toBe(fourth.id);
      });

      it('tells the Board the Session has one Round fewer after the Host skips a track', () => {
        expect(snapshotFor(firstRoundPlaying(), 'board', CONTEXT).counts?.roundCount).toBe(10);
        const revealed = firstRevealed();
        const skipped = decide(
          revealed,
          { type: 'skipTrack', trackId: revealed.tracks[1].id },
          25_000,
        ).state;

        const next = decide(skipped, { type: 'startRound' }, 30_000).state;

        expect(snapshotFor(next, 'board', CONTEXT)).toMatchObject({
          round: { number: 2 },
          counts: { roundCount: 9 },
        });
      });

      it('skips the next track in Joining, so the first Round plays the one after it', () => {
        const joining = decide(loaded(TEN), { type: 'startSession' }, 1_000).state;
        const [first, second] = joining.tracks;
        const skipped = decide(joining, { type: 'skipTrack', trackId: first.id }, 1_500).state;
        const joined = decide(
          skipped,
          { type: 'joinSession', nickname: 'Alice', token: 'tok-1' },
          2_000,
        ).state;

        const { state, effects } = decide(joined, { type: 'startRound' }, 3_000);
        expect(effects).toContainEqual({
          type: 'playTrack',
          round: 1,
          trackId: second.id,
          offsetMs: 0,
        });
        expect(state.round?.number).toBe(1);
      });

      it('ignores a skip while a Round plays, or of a track no longer up next', () => {
        const playing = firstRoundPlaying();
        const revealed = firstRevealed();
        const [first, second] = revealed.tracks;
        const once = decide(revealed, { type: 'skipTrack', trackId: second.id }, 25_000).state;

        for (const [state, trackId] of [
          [playing, playing.tracks[1].id],
          [revealed, first.id],
          [once, second.id],
        ] as const) {
          expect(decide(state, { type: 'skipTrack', trackId }, 26_000)).toEqual({
            state,
            effects: [],
          });
        }
      });

      it('leaves no Round to start once the last track is skipped', () => {
        const two: LoadedPlaylist = {
          id: 'two',
          name: 'Two',
          items: [playable('t1'), playable('t2')],
        };
        const revealed = firstRevealed(two);
        const skipped = decide(
          revealed,
          { type: 'skipTrack', trackId: revealed.tracks[1].id },
          25_000,
        ).state;

        expect(upNext(skipped)).toBeNull();
        expect(snapshotFor(skipped, 'host', CONTEXT).tracksLeft).toBe(0);
        expect(decide(skipped, { type: 'startRound' }, 30_000).refusal).toBe('noTracksLeft');
      });

      it('keeps the last track in Joining, so Round 1 can always start', () => {
        const one: LoadedPlaylist = { id: 'one', name: 'One', items: [playable('t1')] };
        const joining = decide(loaded(one), { type: 'startSession' }, 1_000).state;

        expect(
          decide(joining, { type: 'skipTrack', trackId: joining.tracks[0].id }, 1_500),
        ).toEqual({ state: joining, effects: [] });
      });

      it('has no tracks left in Setup after a skip, and restores every track when the Session starts again', () => {
        const joining = decide(loaded(TEN), { type: 'startSession' }, 1_000).state;
        const skipped = decide(
          joining,
          { type: 'skipTrack', trackId: joining.tracks[0].id },
          1_500,
        ).state;
        const setup = decide(skipped, { type: 'backToSetup' }, 2_000).state;
        expect(snapshotFor(setup, 'host', CONTEXT).tracksLeft).toBe(0);
        expect(upNext(setup)).toBeNull();

        const restarted = decide(setup, { type: 'startSession' }, 2_500).state;
        expect(snapshotFor(restarted, 'host', CONTEXT).tracksLeft).toBe(10);
        expect(upNext(restarted)?.id).toBe(restarted.tracks[0].id);
      });

      it('never shows the Board or a Player Controller the next track', () => {
        const revealed = firstRevealed();
        const nextId = revealed.tracks[1].id;
        expect(JSON.stringify(snapshotFor(revealed, 'board', CONTEXT))).not.toContain(nextId);
        expect(JSON.stringify(snapshotFor(revealed, 'play', CONTEXT, 'tok-1'))).not.toContain(
          nextId,
        );
      });
    });

    describe('joining between Rounds', () => {
      const carol: SessionCommand = { type: 'joinSession', nickname: 'Carol', token: 'tok-3' };
      /** The Board's standings as [Nickname, points, New] triples. */
      const standings = (state: SessionState) =>
        snapshotFor(state, 'board', CONTEXT).standings?.map(({ nickname, points, isNew }) => [
          nickname,
          points,
          isNew,
        ]);

      it.each([
        ['during a Round', firstRoundPlaying],
        ['at the Reveal', firstRevealed],
      ])('lets a Player join %s', (_, at) => {
        const { state, effects, refusal } = decide(at(), carol, 25_000);

        expect(refusal).toBeUndefined();
        expect(effects).toEqual([{ type: 'broadcast' }]);
        expect(state.players.map(({ nickname }) => nickname)).toEqual(['Alice', 'Bob', 'Carol']);
      });

      it('shows a Player who joined during a Round on the Board from its Reveal, tagged New with 0 points', () => {
        const joined = decide(firstRoundPlaying(), carol, 5_000).state;

        expect(snapshotFor(joined, 'board', CONTEXT).race?.map(({ nickname }) => nickname)).toEqual(
          ['Alice', 'Bob'],
        );
        expect(standings(decide(joined, { type: 'endRound' }, 20_000).state)).toEqual([
          ['Alice', 0, false],
          ['Bob', 0, false],
          ['Carol', 0, true],
        ]);
      });

      it('tags a Player who joined at the Reveal New on the Board straight away', () => {
        expect(standings(decide(firstRevealed(), carol, 25_000).state)).toContainEqual([
          'Carol',
          0,
          true,
        ]);
      });

      it('drops the New tag once the Player has played a Round', () => {
        const steps: [number, SessionCommand][] = [
          [25_000, carol],
          [30_000, { type: 'startRound' }],
          [30_400, { type: 'trackPlaying', round: 2, trackId: CURRENT_TRACK }],
          [40_000, { type: 'endRound' }],
        ];
        const revealed = steps.reduce(
          (state, [now, command]) => decide(state, command, now).state,
          firstRevealed(),
        );

        expect(standings(revealed)).toContainEqual(['Carol', 0, false]);
      });
    });

    it('carries the points across Rounds, and lets a Player who joined during one play the next', () => {
      const session = firstRoundPlaying();
      const [first, second] = session.tracks;
      const steps: [number, SessionCommand][] = [
        [5_000, { type: 'sendGuess', token: 'tok-1', field: 'title', text: first.title }],
        [6_000, { type: 'joinSession', nickname: 'Carol', token: 'tok-3' }],
        [20_000, { type: 'endRound' }],
        // The music stays paused through the Reveal: a late report for Round 1 starts nothing.
        [21_000, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
        [30_000, { type: 'startRound' }],
        [30_400, { type: 'trackPlaying', round: 2, trackId: CURRENT_TRACK }],
        [31_000, { type: 'sendGuess', token: 'tok-3', field: 'title', text: second.title }],
        [32_000, { type: 'sendGuess', token: 'tok-1', field: 'title', text: second.title }],
        [40_000, { type: 'endRound' }],
      ];
      const decisions: Decision[] = [];
      const revealed = steps.reduce((state, [now, command]) => {
        const decision = decide(state, command, now);
        decisions.push(decision);
        return decision.state;
      }, session);

      expect(decisions[3]).toEqual({ state: decisions[2].state, effects: [] });
      expect(snapshotFor(revealed, 'host', CONTEXT).round?.guesses.map((g) => g.nickname)).toEqual([
        'Alice',
        'Bob',
        'Carol',
      ]);
      expect(snapshotFor(revealed, 'board', CONTEXT).standings).toEqual([
        { nickname: 'Alice', color: PLAYER_COLORS[0], points: 5, rank: 1, isNew: false },
        { nickname: 'Carol', color: PLAYER_COLORS[2], points: 3, rank: 2, isNew: false },
        { nickname: 'Bob', color: PLAYER_COLORS[1], points: 0, rank: 3, isNew: false },
      ]);
    });
  });

  describe('a track that fails to play', () => {
    /** Runs timed commands from `state`, keeping only the last state. */
    function after(state: SessionState, ...steps: [number, SessionCommand][]): SessionState {
      return steps.reduce((current, [now, command]) => decide(current, command, now).state, state);
    }

    /** Alice (tok-1) in a Session of `playlist`, its first Round started at 3 s, its track not playing yet. */
    function firstRoundStarting(playlist: LoadedPlaylist = TEN): SessionState {
      return after(
        loaded(playlist),
        [1_000, { type: 'startSession' }],
        [2_000, { type: 'joinSession', nickname: 'Alice', token: 'tok-1' }],
        [3_000, { type: 'startRound' }],
      );
    }

    const failed = (state: SessionState): SessionCommand => ({
      type: 'trackFailed',
      round: state.round!.number,
      trackId: state.round!.track.id,
    });

    it('skips a track the music source fails to play, and tries the next one in the same Round', () => {
      const before = firstRoundStarting();
      const [first, second] = before.tracks;

      const { state, effects } = decide(before, failed(before), 3_200);

      expect(state.phase).toBe('round');
      expect(state.round).toMatchObject({ number: 1, track: second, endsAt: null });
      expect(effects).toEqual([
        { type: 'playTrack', round: 1, trackId: second.id, offsetMs: 0 },
        { type: 'schedulePlaybackTimeout', round: 1, trackId: second.id, delayMs: 5_000 },
        { type: 'broadcast' },
      ]);
      expect(snapshotFor(state, 'host', CONTEXT).failedTracks).toEqual([
        { title: first.title, artists: first.artists, coverUrl: first.coverUrl },
      ]);
      expect(snapshotFor(state, 'host', CONTEXT).tracksLeft).toBe(8);
    });

    const timedOut = (state: SessionState): SessionCommand => ({
      type: 'playbackTimedOut',
      round: state.round!.number,
      trackId: state.round!.track.id,
    });

    it('skips a track the Host Console has not reported playing 5 s after it was asked for', () => {
      const before = firstRoundStarting();
      const [first, second] = before.tracks;

      const { state, effects } = decide(before, timedOut(before), 8_000);

      expect(state.round).toMatchObject({ number: 1, track: second, endsAt: null });
      expect(effects).toContainEqual({
        type: 'playTrack',
        round: 1,
        trackId: second.id,
        offsetMs: 0,
      });
      expect(snapshotFor(state, 'host', CONTEXT).failedTracks).toEqual([
        { title: first.title, artists: first.artists, coverUrl: first.coverUrl },
      ]);
    });

    it('opens no Round for a failed track: the Board and phones still wait for Round 1', () => {
      const before = firstRoundStarting();

      const state = after(before, [3_200, failed(before)]);

      // The failed track was skipped, so the Session has one Round fewer.
      const { counts, ...board } = snapshotFor(state, 'board', CONTEXT);
      const { counts: countsBefore, ...boardBefore } = snapshotFor(before, 'board', CONTEXT);
      expect(board).toEqual(boardBefore);
      expect(counts).toEqual({ ...countsBefore, roundCount: countsBefore!.roundCount - 1 });
      const {
        counts: phoneCounts,
        tracksLeft,
        ...phone
      } = snapshotFor(state, 'play', CONTEXT, 'tok-1');
      const {
        counts: phoneCountsBefore,
        tracksLeft: tracksLeftBefore,
        ...phoneBefore
      } = snapshotFor(before, 'play', CONTEXT, 'tok-1');
      expect(phone).toEqual(phoneBefore);
      expect(phoneCounts).toEqual(counts);
      expect(phoneCountsBefore).toEqual(countsBefore);
      expect(tracksLeft).toBe(tracksLeftBefore - 1);
    });

    it('ignores a timeout once the track plays, and a report for a track already skipped', () => {
      const before = firstRoundStarting();
      const playing = after(before, [
        3_400,
        { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK },
      ]);
      expect(decide(playing, timedOut(before), 8_000)).toEqual({ state: playing, effects: [] });

      const skipped = after(before, [3_200, failed(before)]);
      expect(decide(skipped, timedOut(before), 8_000)).toEqual({ state: skipped, effects: [] });
    });

    it('opens no Round on a playing report for a track it already skipped', () => {
      const before = firstRoundStarting();
      const skipped = after(before, [8_000, timedOut(before)]);

      const late: SessionCommand = { type: 'trackPlaying', round: 1, trackId: before.tracks[0].id };
      expect(decide(skipped, late, 8_100)).toEqual({ state: skipped, effects: [] });
    });

    it('starts the timer once the next track plays, and forgets the failures', () => {
      const before = firstRoundStarting();
      const skipped = after(before, [3_200, failed(before)]);

      const state = after(skipped, [
        3_600,
        { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK },
      ]);

      expect(snapshotFor(state, 'board', CONTEXT).round).toEqual({
        number: 1,
        roundEndsAt: 33_600,
      });
      expect(snapshotFor(state, 'host', CONTEXT).failedTracks).toEqual([]);
    });

    /** Fails the Round's track `times` times in a row, 5 s apart, from `start`. */
    function failInARow(state: SessionState, times: number, start = 8_000): SessionState {
      return Array.from({ length: times }).reduce<SessionState>(
        (current, _, index) => decide(current, timedOut(current), start + index * 5_000).state,
        state,
      );
    }

    it('stops play in Joining after 3 failures in a row, with the 3 tracks dropped', () => {
      const before = firstRoundStarting();
      const twice = failInARow(before, 2);

      const { state, effects } = decide(twice, failed(twice), 18_000);

      expect(state.phase).toBe('joining');
      expect(state.round).toBeNull();
      expect(effects).toEqual([{ type: 'pauseAudio' }, { type: 'broadcast' }]);
      const host = snapshotFor(state, 'host', CONTEXT);
      expect(host.failedTracks.map(({ title }) => title)).toEqual(
        before.tracks.slice(0, 3).map(({ title }) => title),
      );
      expect(host.tracksLeft).toBe(7);
      expect(host.upNext?.id).toBe(before.tracks[3].id);
    });

    it('stops play on the last Reveal after 3 failures in a row, which the Board shows again', () => {
      const revealed = after(
        firstRoundStarting(),
        [3_400, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
        [5_000, { type: 'sendGuess', token: 'tok-1', field: 'title', text: 'Track t1' }],
        [10_000, { type: 'endRound' }],
      );
      const starting = after(revealed, [20_000, { type: 'startRound' }]);

      const state = failInARow(starting, 3, 25_000);

      expect(state.phase).toBe('reveal');
      expect(state.round).toEqual(revealed.round);
      expect(snapshotFor(state, 'board', CONTEXT)).toEqual(snapshotFor(revealed, 'board', CONTEXT));
      expect(snapshotFor(state, 'host', CONTEXT).failedTracks).toHaveLength(3);
    });

    it('takes the voided Round’s number again after stopping where a Round was voided', () => {
      const voided = after(
        firstRoundStarting(),
        [3_400, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
        [5_000, { type: 'voidRound' }],
        [6_000, { type: 'startRound' }],
      );

      const stopped = failInARow(voided, 3, 11_000);
      expect(stopped.phase).toBe('voided');

      const restarted = after(stopped, [30_000, { type: 'startRound' }]);
      expect(restarted.round?.number).toBe(1);
    });

    it('tells the Host Console play stopped, until the Host starts a Round again', () => {
      const stopped = failInARow(firstRoundStarting(), 3);
      expect(snapshotFor(stopped, 'host', CONTEXT).playbackStopped).toBe(true);

      const { state } = decide(stopped, { type: 'startRound' }, 30_000);

      expect(state.phase).toBe('round');
      expect(snapshotFor(state, 'host', CONTEXT)).toMatchObject({
        playbackStopped: false,
        failedTracks: [],
      });
      expect(failInARow(state, 2, 35_000).phase).toBe('round');
    });

    it('keeps counting failures in a row across a voided Round, since no track played between', () => {
      const twice = failInARow(firstRoundStarting(), 2);
      const restarted = after(
        twice,
        [20_000, { type: 'voidRound' }],
        [21_000, { type: 'startRound' }],
      );

      const state = failInARow(restarted, 1, 26_000);

      expect(state.phase).toBe('voided');
      expect(snapshotFor(state, 'host', CONTEXT).playbackStopped).toBe(true);
    });

    it('forgets the failures when the Host goes back to Setup', () => {
      const stopped = failInARow(firstRoundStarting(), 3);

      const state = after(stopped, [30_000, { type: 'backToSetup' }]);

      expect(snapshotFor(state, 'host', CONTEXT)).toMatchObject({
        playbackStopped: false,
        failedTracks: [],
      });
    });

    it('keeps the Guesses of a Player who rejoined while the Round was starting on the Reveal play stops at', () => {
      const revealed = after(
        firstRoundStarting(),
        [3_400, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
        [5_000, { type: 'sendGuess', token: 'tok-1', field: 'title', text: 'Track t1' }],
        [10_000, { type: 'endRound' }],
        [11_000, { type: 'playerDisconnected', token: 'tok-1' }],
        [20_000, { type: 'startRound' }],
        [22_000, { type: 'rejoinSession', nickname: 'Alice', token: 'tok-new' }],
      );

      const state = failInARow(revealed, 3, 25_000);

      expect(state.phase).toBe('reveal');
      const guesses = snapshotFor(state, 'host', CONTEXT).round?.guesses;
      expect(guesses?.[0]).toMatchObject({
        nickname: 'Alice',
        guesses: { title: { status: 'sent', text: 'Track t1' } },
      });
      const overruled = decide(
        state,
        { type: 'overruleGuess', round: 1, nickname: 'Alice', field: 'title' },
        40_000,
      ).state;
      expect(snapshotFor(overruled, 'host', CONTEXT).round?.guesses[0].hostCalls.title).toBe(true);
    });

    it('stops play when the track that fails was the last one, so the Host can show the Results', () => {
      const two: LoadedPlaylist = {
        id: 'two',
        name: 'Two',
        items: [playable('t1'), playable('t2')],
      };
      const revealed = after(
        firstRoundStarting(two),
        [3_400, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
        [10_000, { type: 'endRound' }],
        [20_000, { type: 'startRound' }],
      );

      const state = failInARow(revealed, 1, 25_000);

      expect(state.phase).toBe('reveal');
      expect(snapshotFor(state, 'host', CONTEXT)).toMatchObject({
        tracksLeft: 0,
        playbackStopped: false,
      });
      expect(decide(state, { type: 'showResults' }, 30_000).state.phase).toBe('results');
    });
  });

  describe('the music stopping', () => {
    /** Runs timed commands from `state`, keeping only the last state. */
    function after(state: SessionState, ...steps: [number, SessionCommand][]): SessionState {
      return steps.reduce((current, [now, command]) => decide(current, command, now).state, state);
    }

    /** Alice (tok-1) in a Session of TEN, its first Round started at 3 s, its track not playing yet. */
    function firstRoundStarting(): SessionState {
      return after(
        loaded(TEN),
        [1_000, { type: 'startSession' }],
        [2_000, { type: 'joinSession', nickname: 'Alice', token: 'tok-1' }],
        [3_000, { type: 'startRound' }],
      );
    }

    const REASON = 'Your Spotify sign-in ran out. Sign in again.';
    const STOPPED: SessionCommand = { type: 'musicStopped', reason: REASON };
    /** The music stop as the Host Console sees it, right after the music stopped. */
    const STOP = { reason: REASON, reconnecting: false, reconnectFailed: false };

    /** The same Round, its track playing from 3.4 s, so it ends at 33.4 s. */
    function firstRoundPlaying(): SessionState {
      return after(firstRoundStarting(), [
        3_400,
        { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK },
      ]);
    }

    it('tells the Host Console, and lets the Round run on to its timer', () => {
      const before = firstRoundPlaying();

      const { state, effects } = decide(before, STOPPED, 10_000);

      expect(snapshotFor(state, 'host', CONTEXT).musicStop).toEqual(STOP);
      expect(state.phase).toBe('round');
      expect(state.round).toEqual(before.round);
      expect(effects).toEqual([{ type: 'broadcast' }]);
      const timedOut = decide(state, { type: 'roundTimedOut', round: 1 }, 33_400).state;
      expect(timedOut.phase).toBe('reveal');
    });

    it('says the music is still stopped when it stops again before it worked, with the new reason', () => {
      const state = after(
        firstRoundPlaying(),
        [10_000, STOPPED],
        [11_000, { type: 'reconnectMusic' }],
        [12_000, { type: 'musicStopped', reason: 'Spotify went offline in this tab.' }],
      );

      expect(snapshotFor(state, 'host', CONTEXT).musicStop).toEqual({
        reason: 'Spotify went offline in this tab.',
        reconnecting: false,
        reconnectFailed: true,
      });
    });

    it('shows nothing on the Board or the phones', () => {
      const before = firstRoundPlaying();

      const state = after(before, [10_000, STOPPED]);

      expect(snapshotFor(state, 'board', CONTEXT)).toEqual(snapshotFor(before, 'board', CONTEXT));
      expect(snapshotFor(state, 'play', CONTEXT, 'tok-1')).toEqual(
        snapshotFor(before, 'play', CONTEXT, 'tok-1'),
      );
    });

    it('refuses to start a Round until the music works again', () => {
      const revealed = after(
        firstRoundPlaying(),
        [10_000, STOPPED],
        [11_000, { type: 'endRound' }],
      );

      const { state, effects, refusal } = decide(revealed, { type: 'startRound' }, 12_000);

      expect(refusal).toBe('musicStopped');
      expect(state).toBe(revealed);
      expect(effects).toEqual([]);
    });

    it('skips no track while the music is stopped: the Round still starting waits for it', () => {
      const stopped = after(firstRoundStarting(), [3_200, STOPPED]);
      const { number, track } = stopped.round!;

      const timedOut = decide(
        stopped,
        { type: 'playbackTimedOut', round: number, trackId: track.id },
        8_000,
      );
      const failed = decide(
        stopped,
        { type: 'trackFailed', round: number, trackId: track.id },
        8_000,
      );

      expect(timedOut).toEqual({ state: stopped, effects: [] });
      expect(failed).toEqual({ state: stopped, effects: [] });
    });

    it('stays stopped into a New Session: the music source is the same', () => {
      const results = after(
        firstRoundPlaying(),
        [10_000, STOPPED],
        [11_000, { type: 'endSession' }],
        [12_000, { type: 'showResults' }],
      );

      const state = after(results, [13_000, { type: 'newSession' }]);

      expect(snapshotFor(state, 'host', CONTEXT).musicStop).toEqual(STOP);
    });

    describe('reconnecting', () => {
      it('asks the music source to reconnect when the Host clicks Reconnect', () => {
        const stopped = after(firstRoundPlaying(), [10_000, STOPPED]);

        const { state, effects } = decide(stopped, { type: 'reconnectMusic' }, 11_000);

        expect(snapshotFor(state, 'host', CONTEXT).musicStop).toEqual({
          ...STOP,
          reconnecting: true,
        });
        expect(effects).toEqual([{ type: 'reconnectMusicSource', stop: 1 }, { type: 'broadcast' }]);
      });

      it('asks once while a reconnect is being tried', () => {
        const reconnecting = after(
          firstRoundPlaying(),
          [10_000, STOPPED],
          [11_000, { type: 'reconnectMusic' }],
        );

        expect(decide(reconnecting, { type: 'reconnectMusic' }, 11_500)).toEqual({
          state: reconnecting,
          effects: [],
        });
      });

      it('says the music is still stopped, and why, when the reconnect fails', () => {
        const reconnecting = after(
          firstRoundPlaying(),
          [10_000, STOPPED],
          [11_000, { type: 'reconnectMusic' }],
        );

        const { state, effects } = decide(
          reconnecting,
          { type: 'musicReconnectFailed', stop: 1, reason: 'Spotify is unreachable.' },
          12_000,
        );

        expect(snapshotFor(state, 'host', CONTEXT).musicStop).toEqual({
          reason: 'Spotify is unreachable.',
          reconnecting: false,
          reconnectFailed: true,
        });
        expect(effects).toEqual([{ type: 'broadcast' }]);
        expect(decide(state, { type: 'reconnectMusic' }, 13_000).effects).toContainEqual({
          type: 'reconnectMusicSource',
          stop: 1,
        });
      });

      it('ignores a reconnect that answers an earlier stop: the music stopped again since', () => {
        const stoppedAgain = after(
          firstRoundPlaying(),
          [10_000, STOPPED],
          [11_000, { type: 'reconnectMusic' }],
          [11_500, { type: 'musicStopped', reason: 'Spotify is unreachable.' }],
        );

        const worked = decide(stoppedAgain, { type: 'musicReconnected', stop: 1 }, 12_000);
        const failed = decide(
          stoppedAgain,
          { type: 'musicReconnectFailed', stop: 1, reason: REASON },
          12_000,
        );

        expect(worked).toEqual({ state: stoppedAgain, effects: [] });
        expect(failed).toEqual({ state: stoppedAgain, effects: [] });
        expect(snapshotFor(stoppedAgain, 'host', CONTEXT).musicStop).toEqual({
          reason: 'Spotify is unreachable.',
          reconnecting: false,
          reconnectFailed: true,
        });
      });

      it('asks nothing while the music works', () => {
        const before = firstRoundPlaying();

        expect(decide(before, { type: 'reconnectMusic' }, 11_000)).toEqual({
          state: before,
          effects: [],
        });
      });

      it('lets Rounds start again once the music works', () => {
        const revealed = after(
          firstRoundPlaying(),
          [10_000, STOPPED],
          [11_000, { type: 'endRound' }],
        );

        const { state, effects } = decide(revealed, { type: 'musicReconnected', stop: 1 }, 12_000);

        expect(snapshotFor(state, 'host', CONTEXT).musicStop).toBeNull();
        expect(effects).toEqual([{ type: 'broadcast' }]);
        expect(decide(state, { type: 'startRound' }, 13_000).state.phase).toBe('round');
      });

      it('plays the Round’s track again from where it is now, leaving the timer as it was', () => {
        const stopped = after(firstRoundPlaying(), [10_000, STOPPED]);

        const { state, effects } = decide(stopped, { type: 'musicReconnected', stop: 1 }, 15_400);

        expect(state.round).toEqual(stopped.round);
        expect(effects).toEqual([
          { type: 'playTrack', round: 1, trackId: stopped.round!.track.id, offsetMs: 12_000 },
          { type: 'broadcast' },
        ]);
      });

      it('plays the track of a Round still starting from its start, skipping it if it fails to play', () => {
        const stopped = after(firstRoundStarting(), [3_200, STOPPED]);
        const { id } = stopped.round!.track;

        const { effects } = decide(stopped, { type: 'musicReconnected', stop: 1 }, 9_000);

        expect(effects).toEqual([
          { type: 'playTrack', round: 1, trackId: id, offsetMs: 0 },
          { type: 'schedulePlaybackTimeout', round: 1, trackId: id, delayMs: 5_000 },
          { type: 'broadcast' },
        ]);
      });

      it('changes nothing when the music was not stopped', () => {
        const before = firstRoundPlaying();

        expect(decide(before, { type: 'musicReconnected', stop: 1 }, 11_000)).toEqual({
          state: before,
          effects: [],
        });
      });
    });
  });

  describe('ending the Session', () => {
    /** Two playable tracks, t1 and t2. */
    const TWO: LoadedPlaylist = { id: 'two', name: 'Two', items: [playable('t1'), playable('t2')] };

    /** Runs timed commands from `state`, keeping only the last state. */
    function after(state: SessionState, ...steps: [number, SessionCommand][]): SessionState {
      return steps.reduce((current, [now, command]) => decide(current, command, now).state, state);
    }

    /** Alice (tok-1) and Bob (tok-2) in a Session of `playlist`, its first Round playing from 3.4 s. */
    function firstRoundPlaying(playlist: LoadedPlaylist = TWO): SessionState {
      return after(
        loaded(playlist),
        [1_000, { type: 'startSession' }],
        [2_000, { type: 'joinSession', nickname: 'Alice', token: 'tok-1' }],
        [2_100, { type: 'joinSession', nickname: 'Bob', token: 'tok-2' }],
        [3_000, { type: 'startRound' }],
        [3_400, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
      );
    }

    /** The first Round revealed at 20 s. */
    function firstRevealed(playlist: LoadedPlaylist = TWO): SessionState {
      return after(firstRoundPlaying(playlist), [20_000, { type: 'endRound' }]);
    }

    /** The last Round of a Session of TWO revealed at 50 s: no track is left to play. */
    function lastRevealed(): SessionState {
      return after(
        firstRevealed(),
        [30_000, { type: 'startRound' }],
        [30_400, { type: 'trackPlaying', round: 2, trackId: CURRENT_TRACK }],
        [50_000, { type: 'endRound' }],
      );
    }

    describe('Final results', () => {
      it('shows the Results from the last Reveal, and broadcasts the change', () => {
        const { state, effects } = decide(lastRevealed(), { type: 'showResults' }, 60_000);

        expect(state.phase).toBe('results');
        expect(effects).toEqual([{ type: 'broadcast' }]);
      });

      it.each<[string, () => SessionState]>([
        ['in Setup', () => loaded(TWO)],
        ['in Joining', () => decide(loaded(TWO), { type: 'startSession' }, 1_000).state],
        ['while a Round plays', () => firstRoundPlaying()],
        ['at a Reveal with a track left to play', () => firstRevealed()],
        ['at the Results', () => decide(lastRevealed(), { type: 'showResults' }, 60_000).state],
      ])('ignores showResults %s', (_, before) => {
        const state = before();

        expect(decide(state, { type: 'showResults' }, 70_000)).toEqual({ state, effects: [] });
      });
    });

    describe('final Standings', () => {
      /**
       * One Guess, `seconds` after its Round's track started playing: a right or wrong one sent,
       * or a right one only drafted, so auto-submitted at the Round's end.
       */
      type Step = [
        token: string,
        field: GuessField,
        kind: 'right' | 'wrong' | 'drafted',
        seconds: number,
      ];
      /** A Round's Guesses, and how many seconds after its track started the Host ends it. */
      type PlayedRound = { steps: Step[]; endsAfter?: number };

      /**
       * Plays `rounds` of a 30 s Round each with Alice (tok-1), Bob (tok-2), Carol (tok-3) and
       * Dave (tok-4), ending each early (after 20 s unless it says otherwise), then ends the
       * Session and shows the Results. A right Guess names the track's title or its first artist.
       */
      function resultsAfter(...rounds: PlayedRound[]): SessionState {
        let state = after(
          loaded(TWO),
          [1_000, { type: 'startSession' }],
          [1_100, { type: 'joinSession', nickname: 'Alice', token: 'tok-1' }],
          [1_200, { type: 'joinSession', nickname: 'Bob', token: 'tok-2' }],
          [1_300, { type: 'joinSession', nickname: 'Carol', token: 'tok-3' }],
          [1_400, { type: 'joinSession', nickname: 'Dave', token: 'tok-4' }],
        );
        rounds.forEach(({ steps, endsAfter = 20 }, index) => {
          const number = index + 1;
          const openedAt = 100_000 * number;
          state = after(
            state,
            [openedAt - 500, { type: 'startRound' }],
            [openedAt, { type: 'trackPlaying', round: number, trackId: CURRENT_TRACK }],
          );
          const track = state.tracks[index];
          for (const [token, field, kind, seconds] of steps) {
            const right = field === 'title' ? track.title : track.artists[0];
            const command: SessionCommand =
              kind === 'drafted'
                ? { type: 'draftGuess', token, field, text: right }
                : { type: 'sendGuess', token, field, text: kind === 'right' ? right : 'Nope' };
            state = after(state, [openedAt + seconds * 1_000, command]);
          }
          state = after(state, [openedAt + endsAfter * 1_000, { type: 'endRound' }]);
        });
        return after(state, [900_000, { type: 'endSession' }], [900_100, { type: 'showResults' }]);
      }

      /** The final Standings on the Board, as [Nickname, Points, rank]. */
      const finalStandings = (state: SessionState) =>
        snapshotFor(state, 'board', CONTEXT).standings?.map(({ nickname, points, rank }) => [
          nickname,
          points,
          rank,
        ]);

      it.each<[string, PlayedRound[], [string, number, number][]]>([
        [
          'no Guess at all: everyone shares rank 1',
          [{ steps: [] }],
          [
            ['Alice', 0, 1],
            ['Bob', 0, 1],
            ['Carol', 0, 1],
            ['Dave', 0, 1],
          ],
        ],
        [
          'more Points rank first, however slow',
          [
            {
              steps: [
                ['tok-2', 'title', 'right', 1],
                ['tok-1', 'title', 'right', 15],
                ['tok-1', 'artist', 'right', 16],
              ],
            },
          ],
          [
            ['Alice', 5, 1],
            ['Bob', 3, 2],
            ['Carol', 0, 3],
            ['Dave', 0, 3],
          ],
        ],
        [
          'as many Points: the lower total time over right Guesses ranks first',
          [
            {
              steps: [
                ['tok-2', 'artist', 'right', 4],
                ['tok-1', 'title', 'right', 9],
              ],
            },
          ],
          [
            ['Bob', 3, 1],
            ['Alice', 3, 2],
            ['Carol', 0, 3],
            ['Dave', 0, 3],
          ],
        ],
        [
          'a wrong Guess adds no time',
          [
            {
              steps: [
                ['tok-2', 'title', 'wrong', 2],
                ['tok-2', 'artist', 'right', 4],
                ['tok-1', 'title', 'right', 5],
              ],
            },
          ],
          [
            ['Bob', 3, 1],
            ['Alice', 3, 2],
            ['Carol', 0, 3],
            ['Dave', 0, 3],
          ],
        ],
        [
          'times add up over both fields and every Round',
          [
            {
              steps: [
                ['tok-2', 'artist', 'right', 1],
                ['tok-1', 'title', 'right', 4],
              ],
            },
            {
              steps: [
                ['tok-1', 'title', 'right', 1],
                ['tok-2', 'artist', 'right', 6],
              ],
            },
          ],
          [
            ['Alice', 6, 1],
            ['Bob', 6, 2],
            ['Carol', 0, 3],
            ['Dave', 0, 3],
          ],
        ],
        [
          'a Player’s two right fields of a Round add up',
          [
            {
              steps: [
                ['tok-1', 'title', 'right', 1],
                ['tok-1', 'artist', 'right', 1],
              ],
            },
            {
              steps: [
                ['tok-2', 'title', 'right', 1],
                ['tok-2', 'artist', 'right', 5],
              ],
            },
          ],
          [
            ['Alice', 6, 1],
            ['Bob', 6, 2],
            ['Carol', 0, 3],
            ['Dave', 0, 3],
          ],
        ],
        [
          'an auto-submitted right Guess counts as the full Round length, however early the Round ended',
          [
            { steps: [['tok-1', 'title', 'drafted', 5]], endsAfter: 20 },
            { steps: [['tok-2', 'title', 'drafted', 5]], endsAfter: 28 },
          ],
          [
            ['Alice', 1, 1],
            ['Bob', 1, 1],
            ['Carol', 0, 3],
            ['Dave', 0, 3],
          ],
        ],
        [
          'Players still level share the rank, and the next one skips past them',
          [
            {
              steps: [
                ['tok-1', 'title', 'right', 5],
                ['tok-2', 'artist', 'right', 5],
                ['tok-3', 'title', 'right', 6],
              ],
            },
          ],
          [
            ['Alice', 3, 1],
            ['Bob', 3, 1],
            ['Carol', 2, 3],
            ['Dave', 0, 4],
          ],
        ],
      ])('ranks the Results: %s', (_, rounds, expected) => {
        expect(finalStandings(resultsAfter(...rounds))).toEqual(expected);
      });

      /** Bob ahead of Alice on time, both on 3 Points; Carol and Dave on none. */
      const tieBroken = () =>
        resultsAfter({
          steps: [
            ['tok-2', 'artist', 'right', 4],
            ['tok-1', 'title', 'right', 9],
          ],
        });

      it('shows each Player their final rank at the Results', () => {
        const state = tieBroken();

        expect(snapshotFor(state, 'play', CONTEXT, 'tok-1').yourStanding).toEqual({
          points: 3,
          rank: 2,
          playerCount: 4,
        });
        expect(snapshotFor(state, 'play', CONTEXT, 'tok-2').yourStanding).toEqual({
          points: 3,
          rank: 1,
          playerCount: 4,
        });
      });

      it('shows each Player the winner at the Results, with their points', () => {
        expect(snapshotFor(tieBroken(), 'play', CONTEXT, 'tok-3').winners).toEqual([
          { nickname: 'Bob', points: 3 },
        ]);
      });

      it('shows each Player every winner when Players share rank 1, in Standings order', () => {
        const state = resultsAfter({
          steps: [
            ['tok-1', 'title', 'right', 5],
            ['tok-2', 'artist', 'right', 5],
            ['tok-3', 'title', 'right', 6],
          ],
        });

        expect(snapshotFor(state, 'play', CONTEXT, 'tok-4').winners).toEqual([
          { nickname: 'Alice', points: 3 },
          { nickname: 'Bob', points: 3 },
        ]);
      });

      it('shows a Player no winners outside the Results', () => {
        expect(snapshotFor(loaded(TEN), 'play', CONTEXT, 'tok-1').winners).toBeNull();
        expect(snapshotFor(firstRevealed(), 'play', CONTEXT, 'tok-1').winners).toBeNull();
        expect(snapshotFor(firstRoundPlaying(), 'play', CONTEXT, 'tok-1').winners).toBeNull();
      });

      it('shows the Host Console the final Standings at the Results, and none before', () => {
        expect(snapshotFor(tieBroken(), 'host', CONTEXT).standings).toEqual([
          { nickname: 'Bob', points: 3, rank: 1 },
          { nickname: 'Alice', points: 3, rank: 2 },
          { nickname: 'Carol', points: 0, rank: 3 },
          { nickname: 'Dave', points: 0, rank: 3 },
        ]);
        expect(snapshotFor(firstRevealed(), 'host', CONTEXT).standings).toBeNull();
      });

      it.each(['board', 'play'] as const)(
        'shows the %s no track nor Guesses at the Results, only the Standings',
        (display) => {
          expect(snapshotFor(tieBroken(), display, CONTEXT, 'tok-1')).toMatchObject({
            reveal: null,
            revealedGuesses: null,
          });
        },
      );
    });

    describe('End Session', () => {
      it('reveals the Round playing first: its Guesses are judged and scored, and the music pauses', () => {
        const session = firstRoundPlaying();
        const text = session.tracks[0].title;
        const playing = after(session, [
          5_000,
          { type: 'sendGuess', token: 'tok-1', field: 'title', text },
        ]);

        const { state, effects } = decide(playing, { type: 'endSession' }, 6_000);

        expect(state.phase).toBe('reveal');
        expect(effects).toEqual([{ type: 'pauseAudio' }, { type: 'broadcast' }]);
        const alice = snapshotFor(state, 'host', CONTEXT).round?.guesses[0];
        expect(alice?.judgements).toEqual({ title: 'right', artist: 'passed' });
        expect(alice?.score).toEqual({ points: 3, grade: 'great' });
      });

      it('leaves no Round to play, so its Reveal offers only Final results', () => {
        const ended = decide(firstRoundPlaying(), { type: 'endSession' }, 6_000).state;

        expect(snapshotFor(ended, 'host', CONTEXT)).toMatchObject({ tracksLeft: 0, upNext: null });
        expect(decide(ended, { type: 'startRound' }, 7_000).refusal).toBe('noTracksLeft');
        expect(decide(ended, { type: 'showResults' }, 7_000).state.phase).toBe('results');
      });

      it('ends the Session from a Reveal with tracks left, staying on that Reveal', () => {
        const before = firstRevealed();

        const { state, effects } = decide(before, { type: 'endSession' }, 30_000);

        expect(state.phase).toBe('reveal');
        expect(state.round).toBe(before.round);
        expect(effects).toEqual([{ type: 'broadcast' }]);
        expect(decide(state, { type: 'showResults' }, 31_000).state.phase).toBe('results');
      });

      it.each<[string, () => SessionState]>([
        ['in Setup', () => loaded(TWO)],
        [
          'in Joining, before the first Round',
          () => decide(loaded(TWO), { type: 'startSession' }, 1_000).state,
        ],
        ['at the Results', () => decide(lastRevealed(), { type: 'showResults' }, 60_000).state],
      ])('ignores endSession %s', (_, before) => {
        const state = before();

        expect(decide(state, { type: 'endSession' }, 70_000)).toEqual({ state, effects: [] });
      });
    });

    it('refuses a join at the Results: the Session has ended', () => {
      const results = decide(lastRevealed(), { type: 'showResults' }, 60_000).state;

      const { state, refusal } = decide(
        results,
        { type: 'joinSession', nickname: 'Carol', token: 'tok-3' },
        61_000,
      );

      expect(refusal).toBe('ended');
      expect(state).toBe(results);
    });

    describe('New Session', () => {
      const settings: RoundSettings = {
        roundLengthSeconds: 45,
        startPosition: 'fixed',
        fixedOffsetSeconds: 60,
      };

      /** The Results of a Session of TWO whose Host set `settings` before its last Round. */
      function results(): SessionState {
        return after(
          firstRevealed(),
          [25_000, { type: 'setRoundSettings', settings }],
          [30_000, { type: 'startRound' }],
          [30_400, { type: 'trackPlaying', round: 2, trackId: CURRENT_TRACK }],
          [50_000, { type: 'endRound' }],
          [60_000, { type: 'showResults' }],
        );
      }

      it('goes back to Setup with the same Playlist and settings, and revokes every Player’s token', () => {
        const { state, effects } = decide(results(), { type: 'newSession' }, 70_000);

        expect(state.phase).toBe('setup');
        expect(effects).toEqual([{ type: 'revokePlayerTokens' }, { type: 'broadcast' }]);
        expect(snapshotFor(state, 'host', CONTEXT)).toMatchObject({
          playlist: { status: 'loaded', id: 'two', loadedCount: 2, skippedCount: 0 },
          settings,
          players: [],
          round: null,
          tracksLeft: 0,
          standings: null,
        });
      });

      it('no longer knows the old Players: their Controllers have no Player', () => {
        const state = decide(results(), { type: 'newSession' }, 70_000).state;

        expect(snapshotFor(state, 'play', CONTEXT, 'tok-1').you).toBeNull();
        expect(decide(state, { type: 'playerConnected', token: 'tok-1' }, 71_000).effects).toEqual(
          [],
        );
      });

      it('starts again from scratch: every track to play, joins open, no points', () => {
        const state = after(
          results(),
          [70_000, { type: 'newSession' }],
          [71_000, { type: 'startSession' }],
          [72_000, { type: 'joinSession', nickname: 'Alice', token: 'tok-9' }],
        );

        expect(snapshotFor(state, 'host', CONTEXT)).toMatchObject({
          phase: 'joining',
          tracksLeft: 2,
          players: [{ nickname: 'Alice', color: '#FF2E93', online: true, points: 0 }],
        });
        expect(state.players[0].color).toBe(PLAYER_COLORS[0]);
      });

      it('ignores the timeout of the last Session’s Round 1 while the new Round 1 waits for its track', () => {
        // Round 1 of the last Session was ended with its 30 s timeout still due at 33.4 s.
        const waiting = after(
          decide(firstRoundPlaying(), { type: 'endSession' }, 6_000).state,
          [10_000, { type: 'showResults' }],
          [11_000, { type: 'newSession' }],
          [12_000, { type: 'startSession' }],
          [13_000, { type: 'joinSession', nickname: 'Alice', token: 'tok-9' }],
          [33_000, { type: 'startRound' }],
        );

        expect(decide(waiting, { type: 'roundTimedOut', round: 1 }, 33_400)).toEqual({
          state: waiting,
          effects: [],
        });
      });

      it.each<[string, () => SessionState]>([
        ['in Joining', () => decide(loaded(TWO), { type: 'startSession' }, 1_000).state],
        ['while a Round plays', () => firstRoundPlaying()],
        ['at the last Reveal', () => lastRevealed()],
      ])('ignores newSession %s', (_, before) => {
        const state = before();

        expect(decide(state, { type: 'newSession' }, 70_000)).toEqual({ state, effects: [] });
      });
    });
  });

  describe('overruling a Guess', () => {
    /**
     * A Session of two tracks, t1 then t2, with Alice (tok-1) and Bob (tok-2) in its first Round,
     * revealed at 20 s: Alice sent "Yesterday" for the title at 10 s and passed the artist, and Bob
     * sent the right title at 11 s.
     */
    function revealed(): SessionState {
      const two: LoadedPlaylist = {
        id: 'two',
        name: 'Two',
        items: [playable('t1'), playable('t2')],
      };
      const commands: [number, SessionCommand][] = [
        [1_000, { type: 'startSession' }],
        [2_000, { type: 'joinSession', nickname: 'Alice', token: 'tok-1' }],
        [2_100, { type: 'joinSession', nickname: 'Bob', token: 'tok-2' }],
        [3_000, { type: 'startRound' }],
        [4_000, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
        [10_000, { type: 'sendGuess', token: 'tok-1', field: 'title', text: 'Yesterday' }],
        [10_500, { type: 'passGuess', token: 'tok-1', field: 'artist' }],
        [11_000, { type: 'sendGuess', token: 'tok-2', field: 'title', text: 'Track t1' }],
        [20_000, { type: 'endRound' }],
      ];
      return commands.reduce(
        (state, [now, command]) => decide(state, command, now).state,
        loaded(two),
      );
    }

    const overrule = (nickname: string, field: GuessField, round = 1): SessionCommand => ({
      type: 'overruleGuess',
      round,
      nickname,
      field,
    });

    /** Each Player's Judgements, Round score and Host calls, as the Host Console shows them. */
    function hostGuesses(state: SessionState) {
      return snapshotFor(state, 'host', CONTEXT).round?.guesses.map(
        ({ nickname, judgements, score, hostCalls }) => ({
          nickname,
          judgements,
          score,
          hostCalls,
        }),
      );
    }

    it('flips a wrong Guess to right, and rescores the Round with the speed bonus it now earns', () => {
      const { state, effects } = decide(revealed(), overrule('Alice', 'title'), 25_000);

      expect(effects).toEqual([{ type: 'broadcast' }]);
      expect(hostGuesses(state)).toEqual([
        {
          nickname: 'Alice',
          judgements: { title: 'right', artist: 'passed' },
          score: { points: 3, grade: 'great' },
          hostCalls: { title: true, artist: false },
        },
        {
          nickname: 'Bob',
          judgements: { title: 'right', artist: 'passed' },
          score: { points: 2, grade: 'good' },
          hostCalls: { title: false, artist: false },
        },
      ]);
    });

    it('flips a right Guess to wrong, and the Board’s Standings and each Player’s rank follow', () => {
      const { state } = decide(revealed(), overrule('Bob', 'title'), 25_000);

      expect(snapshotFor(state, 'board', CONTEXT).standings).toEqual([
        { nickname: 'Alice', color: PLAYER_COLORS[0], points: 0, rank: 1, isNew: false },
        { nickname: 'Bob', color: PLAYER_COLORS[1], points: 0, rank: 1, isNew: false },
      ]);
      expect(snapshotFor(state, 'board', CONTEXT).revealedGuesses?.[1]).toMatchObject({
        nickname: 'Bob',
        judgements: { title: 'wrong', artist: 'passed' },
        score: { points: 0, grade: 'missed' },
        hostCalls: { title: true, artist: false },
      });
      expect(snapshotFor(state, 'play', CONTEXT, 'tok-2').yourStanding).toEqual({
        points: 0,
        rank: 1,
        playerCount: 2,
      });
    });

    it('rescores the overruled Player’s field points, which still add up to their Round’s', () => {
      const { state } = decide(revealed(), overrule('Alice', 'title'), 25_000);

      expect(snapshotFor(state, 'play', CONTEXT, 'tok-1').yourRoundScore).toEqual({
        points: 3,
        grade: 'great',
        fieldPoints: { title: 3, artist: 0 },
      });
      expect(snapshotFor(state, 'play', CONTEXT, 'tok-2').yourRoundScore).toEqual({
        points: 2,
        grade: 'good',
        fieldPoints: { title: 2, artist: 0 },
      });
    });

    it('flips an auto-submitted Guess to right for its point alone: it earns no Speed Bonus, nor takes one', () => {
      const commands: [number, SessionCommand][] = [
        [1_000, { type: 'startSession' }],
        [2_000, { type: 'joinSession', nickname: 'Alice', token: 'tok-1' }],
        [2_100, { type: 'joinSession', nickname: 'Bob', token: 'tok-2' }],
        [3_000, { type: 'startRound' }],
        [4_000, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
        [10_000, { type: 'draftGuess', token: 'tok-1', field: 'title', text: 'Track one' }],
        [11_000, { type: 'sendGuess', token: 'tok-2', field: 'title', text: 'Track t1' }],
        [20_000, { type: 'endRound' }],
        [25_000, overrule('Alice', 'title')],
      ];
      const state = commands.reduce(
        (before, [now, command]) => decide(before, command, now).state,
        loaded({ id: 'two', name: 'Two', items: [playable('t1'), playable('t2')] }),
      );

      expect(hostGuesses(state)?.map(({ nickname, score }) => [nickname, score])).toEqual([
        ['Alice', { points: 1, grade: 'good' }],
        ['Bob', { points: 3, grade: 'great' }],
      ]);
    });

    it('flips a Guess on the last Reveal, reached by ending the Session: the final Standings follow', () => {
      const ended = decide(revealed(), { type: 'endSession' }, 22_000).state;

      const overruled = decide(ended, overrule('Bob', 'title'), 25_000).state;
      const results = decide(overruled, { type: 'showResults' }, 26_000).state;

      expect(snapshotFor(results, 'host', CONTEXT).standings).toEqual([
        { nickname: 'Alice', points: 0, rank: 1 },
        { nickname: 'Bob', points: 0, rank: 1 },
      ]);
    });

    it('puts the Judgement back and drops the Host call when the Host flips it again', () => {
      const before = revealed();
      const twice = [overrule('Alice', 'title'), overrule('Alice', 'title')].reduce(
        (state, command, index) => decide(state, command, 25_000 + index * 1_000).state,
        before,
      );

      expect(hostGuesses(twice)).toEqual(hostGuesses(before));
    });

    it.each<[string, () => SessionState, SessionCommand]>([
      ['a passed Guess', revealed, overrule('Alice', 'artist')],
      ['an unknown Nickname', revealed, overrule('Zoe', 'title')],
      ['another Round than the one revealed', revealed, overrule('Alice', 'title', 2)],
      [
        'a Player who joined during the Round',
        () =>
          decide(revealed(), { type: 'joinSession', nickname: 'Carol', token: 'tok-3' }, 21_000)
            .state,
        overrule('Carol', 'title'),
      ],
      [
        'the last Reveal once the next Round has started',
        () => decide(revealed(), { type: 'startRound' }, 30_000).state,
        overrule('Alice', 'title'),
      ],
      [
        'the Round before the Reveal',
        () =>
          [
            { type: 'startRound' },
            { type: 'trackPlaying', round: 2, trackId: CURRENT_TRACK },
            { type: 'sendGuess', token: 'tok-1', field: 'title', text: 'Nope' },
          ].reduce(
            (state, command, index) =>
              decide(state, command as SessionCommand, 30_000 + index * 1_000).state,
            revealed(),
          ),
        overrule('Alice', 'title', 2),
      ],
      [
        'the Results',
        () =>
          [{ type: 'endSession' }, { type: 'showResults' }].reduce(
            (state, command, index) =>
              decide(state, command as SessionCommand, 30_000 + index * 1_000).state,
            revealed(),
          ),
        overrule('Alice', 'title'),
      ],
    ])('overrules nothing for %s', (_, before, command) => {
      const state = before();

      expect(decide(state, command, 60_000)).toEqual({ state, effects: [] });
    });
  });

  describe('voiding a Round', () => {
    /** Runs timed commands from `state`, keeping only the last state. */
    function after(state: SessionState, ...steps: [number, SessionCommand][]): SessionState {
      return steps.reduce((current, [now, command]) => decide(current, command, now).state, state);
    }

    /** Alice (tok-1) and Bob (tok-2) in a Session of TEN, its first Round playing from 3.4 s. */
    function firstRoundPlaying(): SessionState {
      return after(
        loaded(TEN),
        [1_000, { type: 'startSession' }],
        [2_000, { type: 'joinSession', nickname: 'Alice', token: 'tok-1' }],
        [2_100, { type: 'joinSession', nickname: 'Bob', token: 'tok-2' }],
        [3_000, { type: 'startRound' }],
        [3_400, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
      );
    }

    it('stops the music and scores nothing, even for a right Guess', () => {
      const playing = firstRoundPlaying();
      const text = playing.tracks[0].title;
      const guessed = after(playing, [
        5_000,
        { type: 'sendGuess', token: 'tok-1', field: 'title', text },
      ]);

      const { state, effects } = decide(guessed, { type: 'voidRound' }, 6_000);

      expect(state.phase).toBe('voided');
      expect(effects).toEqual([{ type: 'pauseAudio' }, { type: 'broadcast' }]);
      expect(snapshotFor(state, 'host', CONTEXT).players).toEqual([
        { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
        { nickname: 'Bob', color: '#1FE5FF', online: true, points: 0 },
      ]);
    });

    /** The first Round voided at 6 s. */
    const voided = () => decide(firstRoundPlaying(), { type: 'voidRound' }, 6_000).state;

    it('waits for the next Round, which plays the next track and takes the voided Round’s number', () => {
      const before = voided();

      const { state, effects } = decide(before, { type: 'startRound' }, 10_000);

      expect(state.phase).toBe('round');
      expect(state.round?.number).toBe(1);
      expect(state.round?.track).toBe(before.tracks[1]);
      expect(effects[0]).toMatchObject({ type: 'playTrack', trackId: before.tracks[1].id });
      expect(snapshotFor(state, 'host', CONTEXT)).toMatchObject({ tracksLeft: 8 });
    });

    it('tells the Board the next Round reuses the voided Round’s number, out of one Round fewer', () => {
      expect(snapshotFor(firstRoundPlaying(), 'board', CONTEXT).counts?.roundCount).toBe(10);

      const next = decide(voided(), { type: 'startRound' }, 10_000).state;

      expect(snapshotFor(next, 'board', CONTEXT)).toMatchObject({
        round: { number: 1 },
        counts: { roundCount: 9 },
      });
    });

    it('lets the Host end the Session, then show the Results, from a voided Round', () => {
      const { state: ended, effects } = decide(voided(), { type: 'endSession' }, 10_000);

      expect(ended.phase).toBe('voided');
      expect(effects).toEqual([{ type: 'broadcast' }]);
      expect(snapshotFor(ended, 'host', CONTEXT)).toMatchObject({ tracksLeft: 0, upNext: null });
      expect(decide(ended, { type: 'showResults' }, 11_000).state.phase).toBe('results');
    });

    it('offers Final results after voiding the last Round', () => {
      const lastVoided = after(
        loaded({ id: 'one', name: 'One', items: [playable('t1')] }),
        [1_000, { type: 'startSession' }],
        [2_000, { type: 'joinSession', nickname: 'Alice', token: 'tok-1' }],
        [3_000, { type: 'startRound' }],
        [4_000, { type: 'voidRound' }],
      );

      expect(decide(lastVoided, { type: 'showResults' }, 5_000).state.phase).toBe('results');
    });

    it('shows the Board and the Player Controllers neither the track nor any Guess', () => {
      const state = voided();

      expect(snapshotFor(state, 'board', CONTEXT)).toMatchObject({
        phase: 'voided',
        round: { number: 1 },
        race: null,
        reveal: null,
        revealedGuesses: null,
      });
      expect(snapshotFor(state, 'play', CONTEXT, 'tok-1')).toMatchObject({
        phase: 'voided',
        reveal: null,
        revealedGuesses: null,
        yourDrafts: null,
      });
      expect(JSON.stringify(snapshotFor(state, 'board', CONTEXT))).not.toContain(
        state.tracks[0].title,
      );
    });

    it('closes guessing', () => {
      const { refusal } = decide(
        voided(),
        { type: 'sendGuess', token: 'tok-1', field: 'title', text: 'Too late' },
        7_000,
      );

      expect(refusal).toBe('guessingClosed');
    });

    it('ignores the voided Round’s timeout, before and after the next Round starts', () => {
      const before = voided();
      const next = decide(before, { type: 'startRound' }, 10_000).state;

      expect(decide(before, { type: 'roundTimedOut', round: 1 }, 33_400)).toEqual({
        state: before,
        effects: [],
      });
      expect(decide(next, { type: 'roundTimedOut', round: 1 }, 33_400)).toEqual({
        state: next,
        effects: [],
      });
    });

    it.each<[string, () => SessionState]>([
      ['in Joining', () => decide(loaded(TEN), { type: 'startSession' }, 1_000).state],
      ['at a Reveal', () => decide(firstRoundPlaying(), { type: 'endRound' }, 6_000).state],
      ['once voided', voided],
    ])('ignores voidRound %s', (_, before) => {
      const state = before();

      expect(decide(state, { type: 'voidRound' }, 7_000)).toEqual({ state, effects: [] });
    });
  });

  describe('removing a Player', () => {
    /** Runs timed commands from `state`, keeping only the last state. */
    function after(state: SessionState, ...steps: [number, SessionCommand][]): SessionState {
      return steps.reduce((current, [now, command]) => decide(current, command, now).state, state);
    }

    const join = (nickname: string, token: string): SessionCommand => ({
      type: 'joinSession',
      nickname,
      token,
    });
    const remove = (nickname: string): SessionCommand => ({ type: 'removePlayer', nickname });

    /** Joining with Alice (tok-1) and Bob (tok-2) in. */
    const joining = () =>
      after(
        loaded(TEN),
        [1_000, { type: 'startSession' }],
        [2_000, join('Alice', 'tok-1')],
        [2_100, join('Bob', 'tok-2')],
      );

    it('takes the Player out of the Session and revokes their token', () => {
      const { state, effects } = decide(joining(), remove('Alice'), 3_000);

      expect(state.players.map(({ nickname }) => nickname)).toEqual(['Bob']);
      expect(effects).toEqual([
        { type: 'revokePlayerToken', token: 'tok-1' },
        { type: 'broadcast' },
      ]);
      expect(snapshotFor(state, 'play', CONTEXT, 'tok-1').you).toBeNull();
      expect(decide(state, { type: 'playerConnected', token: 'tok-1' }, 4_000).effects).toEqual([]);
    });

    it('frees the slot and the color: a 13th Player can join, in the removed Player’s color', () => {
      const full = after(
        decide(loaded(TEN), { type: 'startSession' }, 1_000).state,
        ...Array.from({ length: 12 }, (_, index): [number, SessionCommand] => [
          2_000 + index,
          join(`P${index}`, `tok-${index}`),
        ]),
      );
      expect(decide(full, join('Late', 'tok-late'), 3_000).refusal).toBe('full');

      const { state, refusal } = decide(
        decide(full, remove('P3'), 4_000).state,
        join('Late', 'tok-late'),
        5_000,
      );

      expect(refusal).toBeUndefined();
      expect(state.players.at(-1)).toMatchObject({ nickname: 'Late', color: PLAYER_COLORS[3] });
    });

    /** Alice and Bob in the first Round, its track playing from 3.4 s. */
    const playing = () =>
      after(
        joining(),
        [3_000, { type: 'startRound' }],
        [3_400, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
      );

    it('drops the Player’s Guesses mid-Round, which ends once everyone left has finished', () => {
      const text = joining().tracks[0].title;
      const guessed = after(
        playing(),
        [5_000, { type: 'sendGuess', token: 'tok-1', field: 'title', text }],
        [5_500, { type: 'passGuess', token: 'tok-1', field: 'artist' }],
        [6_000, { type: 'sendGuess', token: 'tok-2', field: 'title', text: 'Wrong' }],
      );

      const { state, effects } = decide(guessed, remove('Bob'), 7_000);

      expect(state.phase).toBe('reveal');
      expect(effects).toEqual([
        { type: 'revokePlayerToken', token: 'tok-2' },
        { type: 'pauseAudio' },
        { type: 'broadcast' },
      ]);
      expect(snapshotFor(state, 'board', CONTEXT).revealedGuesses).toEqual([
        expect.objectContaining({ nickname: 'Alice', score: { points: 3, grade: 'great' } }),
      ]);
    });

    it('keeps the Round going while someone left has not finished', () => {
      const guessed = after(playing(), [
        5_000,
        { type: 'draftGuess', token: 'tok-1', field: 'title', text: 'Hm' },
      ]);

      const { state } = decide(guessed, remove('Alice'), 6_000);

      expect(state.phase).toBe('round');
      expect(snapshotFor(state, 'board', CONTEXT).race?.map(({ nickname }) => nickname)).toEqual([
        'Bob',
      ]);
      expect(
        snapshotFor(state, 'host', CONTEXT).round?.guesses.map(({ nickname }) => nickname),
      ).toEqual(['Bob']);
    });

    it('takes the Player off the Board’s Reveal and standings', () => {
      const revealed = after(playing(), [10_000, { type: 'endRound' }]);

      const state = decide(revealed, remove('Bob'), 11_000).state;

      const board = snapshotFor(state, 'board', CONTEXT);
      expect(board.players.map(({ nickname }) => nickname)).toEqual(['Alice']);
      expect(board.revealedGuesses?.map(({ nickname }) => nickname)).toEqual(['Alice']);
      expect(board.standings?.map(({ nickname }) => nickname)).toEqual(['Alice']);
    });

    it('keeps the speed bonuses of the Reveal the Player was removed from when the Host overrules', () => {
      const text = joining().tracks[0].title;
      const revealed = after(
        playing(),
        [5_000, { type: 'sendGuess', token: 'tok-1', field: 'title', text }],
        [6_000, { type: 'sendGuess', token: 'tok-2', field: 'title', text }],
        [7_000, { type: 'sendGuess', token: 'tok-2', field: 'artist', text: 'Nope' }],
        [8_000, { type: 'passGuess', token: 'tok-1', field: 'artist' }],
      );

      const state = after(
        revealed,
        [9_000, remove('Alice')],
        [10_000, { type: 'overruleGuess', round: 1, nickname: 'Bob', field: 'artist' }],
      );

      // Bob's title stays second (+1 +1), and his overruled artist is the first right one (+1 +2).
      expect(snapshotFor(state, 'host', CONTEXT).players).toEqual([
        { nickname: 'Bob', color: '#1FE5FF', online: true, points: 5 },
      ]);
    });

    it('frees the Nickname: joining again with it makes a new Player with no points', () => {
      const text = joining().tracks[0].title;
      const scored = after(
        playing(),
        [5_000, { type: 'sendGuess', token: 'tok-1', field: 'title', text }],
        [10_000, { type: 'endRound' }],
      );

      const state = after(scored, [11_000, remove('Alice')], [12_000, join('Alice', 'tok-9')]);

      expect(snapshotFor(state, 'host', CONTEXT).players).toEqual([
        { nickname: 'Bob', color: '#1FE5FF', online: true, points: 0 },
        { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
      ]);
    });

    it('remembers the removed token until a New Session, so a phone offline then is told later', () => {
      const removed = decide(joining(), remove('Alice'), 3_000).state;

      expect(revocationOf(removed, 'tok-1')).toBe('removed');
      expect(revocationOf(removed, 'tok-2')).toBeUndefined();
      const results = after(
        removed,
        [4_000, { type: 'startRound' }],
        [4_400, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
        [5_000, { type: 'endSession' }],
        [6_000, { type: 'showResults' }],
      );
      expect(revocationOf(results, 'tok-1')).toBe('removed');
      expect(
        revocationOf(decide(results, { type: 'newSession' }, 7_000).state, 'tok-1'),
      ).toBeUndefined();
    });

    it('ignores a Nickname no Player holds', () => {
      const state = joining();

      expect(decide(state, remove('Carol'), 3_000)).toEqual({ state, effects: [] });
    });
  });

  describe('rejoining under an offline Player’s Nickname', () => {
    /** Runs timed commands from `state`, keeping only the last state. */
    function after(state: SessionState, ...steps: [number, SessionCommand][]): SessionState {
      return steps.reduce((current, [now, command]) => decide(current, command, now).state, state);
    }

    const join = (nickname: string, token: string): SessionCommand => ({
      type: 'joinSession',
      nickname,
      token,
    });
    const rejoin = (nickname: string, token: string): SessionCommand => ({
      type: 'rejoinSession',
      nickname,
      token,
    });
    const offline = (token: string): SessionCommand => ({ type: 'playerDisconnected', token });

    /** Joining with Alice (tok-1) and Bob (tok-2) in. */
    const joining = () =>
      after(
        loaded(TEN),
        [1_000, { type: 'startSession' }],
        [2_000, join('Alice', 'tok-1')],
        [2_100, join('Bob', 'tok-2')],
      );

    /** Round 1 playing from 4 s, with Alice (tok-1) and Bob (tok-2) taking part. */
    const playing = () =>
      after(
        joining(),
        [3_000, { type: 'startRound' }],
        [4_000, { type: 'trackPlaying', round: 1, trackId: CURRENT_TRACK }],
      );

    /**
     * Round 1 revealed: Alice sent the right title first and a wrong artist, which the Host
     * overruled; Bob passed both fields. Then Alice went offline.
     */
    function revealedWithAliceOffline(): SessionState {
      const before = playing();
      const title = before.tracks[0].title;
      return after(
        before,
        [5_000, { type: 'sendGuess', token: 'tok-1', field: 'title', text: title }],
        [6_000, { type: 'sendGuess', token: 'tok-1', field: 'artist', text: 'Nobody' }],
        [7_000, { type: 'passGuess', token: 'tok-2', field: 'title' }],
        [8_000, { type: 'passGuess', token: 'tok-2', field: 'artist' }],
        [9_000, { type: 'overruleGuess', round: 1, nickname: 'Alice', field: 'artist' }],
        [10_000, offline('tok-1')],
      );
    }

    it('moves the offline Player onto the new token, with their slot, color, points and Guesses', () => {
      const before = revealedWithAliceOffline();

      const { state, effects, refusal } = decide(before, rejoin('alice', 'tok-new'), 20_000);

      expect(refusal).toBeUndefined();
      expect(effects).toEqual([{ type: 'broadcast' }]);
      expect(snapshotFor(state, 'host', CONTEXT).players).toEqual([
        { nickname: 'Alice', color: '#FF2E93', online: true, points: 6 },
        { nickname: 'Bob', color: '#1FE5FF', online: true, points: 0 },
      ]);
      expect(snapshotFor(state, 'board', CONTEXT).players).toEqual(
        snapshotFor(before, 'board', CONTEXT).players.map((card) => ({ ...card, online: true })),
      );
      expect(snapshotFor(state, 'host', CONTEXT).round).toEqual(
        snapshotFor(before, 'host', CONTEXT).round,
      );
      const own = snapshotFor(state, 'play', CONTEXT, 'tok-new');
      expect(own.you).toEqual({ nickname: 'Alice', token: 'tok-new', color: '#FF2E93', points: 6 });
      expect(own.yourStanding).toEqual({ points: 6, rank: 1, playerCount: 2 });
    });

    it('revokes the old token: it is no Player’s any more, and is known as rejoined', () => {
      const state = after(revealedWithAliceOffline(), [20_000, rejoin('Alice', 'tok-new')]);

      expect(snapshotFor(state, 'play', CONTEXT, 'tok-1').you).toBeNull();
      expect(decide(state, { type: 'playerConnected', token: 'tok-1' }, 21_000).effects).toEqual(
        [],
      );
      expect(revocationOf(state, 'tok-1')).toBe('rejoined');
    });

    it('lets the Host overrule the rejoined Player’s Guess on the same Reveal', () => {
      const state = after(
        revealedWithAliceOffline(),
        [20_000, rejoin('Alice', 'tok-new')],
        [21_000, { type: 'overruleGuess', round: 1, nickname: 'Alice', field: 'artist' }],
      );

      expect(snapshotFor(state, 'host', CONTEXT).players[0]).toEqual({
        nickname: 'Alice',
        color: '#FF2E93',
        online: true,
        points: 3,
      });
    });

    it('lets a Player who rejoins mid-Round keep their Drafts and guess on', () => {
      const state = after(
        playing(),
        [5_000, { type: 'draftGuess', token: 'tok-1', field: 'title', text: 'Hey' }],
        [6_000, offline('tok-1')],
        [16_000, rejoin('Alice', 'tok-new')],
      );

      expect(snapshotFor(state, 'play', CONTEXT, 'tok-new').yourDrafts).toEqual({
        title: 'Hey',
        artist: '',
      });
      expect(
        decide(state, { type: 'passGuess', token: 'tok-new', field: 'title' }, 17_000).refusal,
      ).toBeUndefined();
    });

    it('ends the Round once the rejoined Player is back online and everyone has finished', () => {
      const before = after(
        playing(),
        [5_000, { type: 'passGuess', token: 'tok-1', field: 'title' }],
        [5_100, { type: 'passGuess', token: 'tok-1', field: 'artist' }],
        [5_200, offline('tok-1')],
        [5_300, offline('tok-2')],
        [20_000, { type: 'disconnectGraceEnded', token: 'tok-2' }],
      );
      expect(before.phase).toBe('round');

      expect(decide(before, rejoin('Alice', 'tok-new'), 21_000).state.phase).toBe('reveal');
    });

    it('refuses to rejoin under a Nickname whose Player is online', () => {
      const before = joining();

      const { state, effects, refusal } = decide(before, rejoin('Alice', 'tok-new'), 3_000);

      expect(state).toBe(before);
      expect(effects).toEqual([]);
      expect(refusal).toBe('taken');
    });

    it('refuses to rejoin as a Player who went offline less than 10 s ago', () => {
      const before = after(joining(), [3_000, offline('tok-1')]);

      expect(decide(before, rejoin('Alice', 'tok-new'), 12_999).refusal).toBe('taken');
    });

    it('joins as a new Player when no Player holds the Nickname any more: the Host removed them', () => {
      const before = after(
        joining(),
        [3_000, offline('tok-1')],
        [4_000, { type: 'removePlayer', nickname: 'Alice' }],
      );

      const { state, refusal } = decide(before, rejoin('Alice', 'tok-new'), 5_000);

      expect(refusal).toBeUndefined();
      expect(snapshotFor(state, 'play', CONTEXT, 'tok-new').you).toMatchObject({
        nickname: 'Alice',
        token: 'tok-new',
        points: 0,
        color: PLAYER_COLORS[0],
      });
      expect(snapshotFor(state, 'host', CONTEXT).players).toEqual([
        { nickname: 'Bob', color: '#1FE5FF', online: true, points: 0 },
        { nickname: 'Alice', color: '#FF2E93', online: true, points: 0 },
      ]);
    });

    describe('at the Results', () => {
      const results = () =>
        after(
          revealedWithAliceOffline(),
          [11_000, { type: 'endSession' }],
          [12_000, { type: 'showResults' }],
        );

      it('offers to rejoin as an offline Player, so their phone can show their final rank', () => {
        expect(decide(results(), join('Alice', 'tok-new'), 20_000).refusal).toBe('rejoinable');
      });

      it('rejoins them, with their final rank on their phone', () => {
        const { state, refusal } = decide(results(), rejoin('Alice', 'tok-new'), 20_000);

        expect(refusal).toBeUndefined();
        expect(snapshotFor(state, 'play', CONTEXT, 'tok-new').yourStanding).toEqual({
          points: 6,
          rank: 1,
          playerCount: 2,
        });
      });

      it('still refuses a new join: the Session has ended', () => {
        expect(decide(results(), join('Carol', 'tok-new'), 20_000).refusal).toBe('ended');
      });

      it('refuses a rejoin under a Nickname no Player holds: the Session has ended', () => {
        expect(decide(results(), rejoin('Carol', 'tok-new'), 20_000).refusal).toBe('ended');
      });
    });
  });
});
