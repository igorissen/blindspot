import {
  SpotifyHostAudio,
  type SdkPlayer,
  type SdkPlayerOptions,
  type SdkErrorEvent,
  type SdkPlaybackState,
} from './spotify-host-audio';

/** Stands in for the Web Playback SDK's `Spotify.Player`, which a spec drives as Spotify would. */
class FakeSdkPlayer implements SdkPlayer {
  static created: FakeSdkPlayer[] = [];
  readonly volumes: number[] = [];
  activations = 0;
  pauses = 0;
  connected = false;
  disconnected = false;
  /** What `connect` resolves with: `false` is how the SDK says it could not connect. */
  static connects = true;
  /** Makes `setVolume` and `activateElement` reject, as the SDK does before it has connected. */
  static rejects = false;
  private readonly listeners = new Map<string, ((payload: never) => void)[]>();

  constructor(readonly options: SdkPlayerOptions) {
    FakeSdkPlayer.created.push(this);
  }

  connect(): Promise<boolean> {
    this.connected = FakeSdkPlayer.connects;
    return Promise.resolve(FakeSdkPlayer.connects);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  addListener(event: string, listener: (payload: never) => void): boolean {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return true;
  }

  setVolume(volume: number): Promise<void> {
    this.volumes.push(volume);
    return FakeSdkPlayer.rejects ? Promise.reject(new Error('Not connected')) : Promise.resolve();
  }

  pause(): Promise<void> {
    this.pauses++;
    return FakeSdkPlayer.rejects ? Promise.reject(new Error('Not connected')) : Promise.resolve();
  }

  activateElement(): Promise<void> {
    this.activations++;
    return FakeSdkPlayer.rejects ? Promise.reject(new Error('Not connected')) : Promise.resolve();
  }

  /** Fires an SDK event, as Spotify does. */
  emit(event: 'ready', payload: { device_id: string }): void;
  emit(event: 'player_state_changed', payload: SdkPlaybackState | null): void;
  emit(
    event: SdkErrorEvent | 'not_ready',
    payload: { message: string } | { device_id: string },
  ): void;
  emit(event: string, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(payload as never);
  }

  /** Asks for an access token, as the SDK does whenever it connects. */
  token(): Promise<string> {
    return new Promise((resolve) => this.options.getOAuthToken(resolve));
  }
}

/**
 * A playback state from the SDK, playing `trackId` or paused on it, optionally relinked from another
 * id, and loaded unless it says otherwise.
 */
function state(
  trackId: string,
  paused: boolean,
  linkedFrom?: string,
  loading = false,
): SdkPlaybackState {
  return {
    paused,
    loading,
    track_window: {
      current_track: {
        id: trackId,
        linked_from: { id: linkedFrom ?? null },
        name: `Title of ${trackId}`,
        artists: [{ name: 'Moavii' }, { name: 'Guest' }],
        album: { images: [{ url: `https://i.scdn.co/${trackId}-640` }, { url: 'small' }] },
      },
    },
  };
}

/** Resolves once every pending promise callback has run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('the Host Console’s Spotify audio', () => {
  /** What the server answers for the Host's access token. */
  let tokenStatus: number;
  /** What the server answers when asked to play a Theme's track. */
  let themeStatus: number;
  /** Holds the server's answer to a Theme's play until the spec resolves it. */
  let holdTheme: Promise<void> | undefined;
  let requests: { url: string; method: string; body: unknown }[];
  let audio: SpotifyHostAudio;

  const player = () => {
    const [created] = FakeSdkPlayer.created;
    if (!created) throw new Error('No Web Playback SDK player was created');
    return created;
  };

  beforeEach(() => {
    FakeSdkPlayer.created = [];
    FakeSdkPlayer.connects = true;
    FakeSdkPlayer.rejects = false;
    // A player that fails or stops logs why, besides telling the Host.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    requests = [];
    tokenStatus = 200;
    themeStatus = 204;
    holdTheme = undefined;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = String(input);
      requests.push({
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      if (url === '/api/spotify/theme' && init?.method === 'PUT') await holdTheme;
      if (url === '/api/spotify/theme') return new Response(null, { status: themeStatus });
      if (url === '/api/spotify/token' && tokenStatus !== 200) {
        return new Response(null, { status: tokenStatus });
      }
      return url === '/api/spotify/token'
        ? Response.json({ accessToken: 'BQAccessToken' })
        : new Response(null, { status: 204 });
    };
    // The Host Console at 127.0.0.1 is a secure context: the test DOM is not.
    audio = new SpotifyHostAudio(
      () => Promise.resolve(FakeSdkPlayer),
      fetch,
      () => true,
    );
  });

  async function connect(): Promise<void> {
    audio.connect({ status: 'signedIn' });
    await settle();
  }

  it('loads no player before the Host signed in to Spotify', async () => {
    audio.connect({ status: 'signedOut', error: null });
    await settle();

    expect(FakeSdkPlayer.created).toEqual([]);
  });

  it('registers a device named “Blindspot” that keeps the track out of the system’s media controls', async () => {
    await connect();

    expect(player().options).toMatchObject({ name: 'Blindspot', enableMediaSession: false });
    expect(player().connected).toBe(true);
  });

  it('creates one player however many snapshots show the Host signed in', async () => {
    await connect();
    await connect();

    expect(FakeSdkPlayer.created).toHaveLength(1);
  });

  it('hands the player the Host’s access token from the server', async () => {
    await connect();

    expect(await player().token()).toBe('BQAccessToken');
    expect(requests).toContainEqual({ url: '/api/spotify/token', method: 'GET', body: undefined });
  });

  it('reports the device to the server once it is ready, so Rounds play on it', async () => {
    await connect();

    player().emit('ready', { device_id: 'device-1' });
    await settle();

    expect(requests).toContainEqual({
      url: '/api/spotify/device',
      method: 'PUT',
      body: { deviceId: 'device-1' },
    });
  });

  it('reports each new device id, as Spotify gives one when the player reconnects', async () => {
    await connect();

    player().emit('ready', { device_id: 'device-1' });
    player().emit('ready', { device_id: 'device-2' });
    await settle();

    expect(
      requests.filter(({ url }) => url === '/api/spotify/device').map(({ body }) => body),
    ).toEqual([{ deviceId: 'device-1' }, { deviceId: 'device-2' }]);
  });

  describe('whenPlaying', () => {
    let played: string[];

    beforeEach(async () => {
      played = [];
      await connect();
    });

    const wait = (trackId: string) =>
      void audio.whenPlaying(trackId).then(() => played.push(trackId));

    it('resolves at the first “playing” state for the Round’s track', async () => {
      wait('track-a');

      player().emit('player_state_changed', state('track-a', true));
      await settle();
      expect(played).toEqual([]);

      player().emit('player_state_changed', state('track-a', false));
      await settle();
      expect(played).toEqual(['track-a']);
    });

    it('waits while the track is still loading, which the SDK reports before it is heard', async () => {
      wait('track-a');

      player().emit('player_state_changed', state('track-a', false, undefined, true));
      await settle();
      expect(played).toEqual([]);

      player().emit('player_state_changed', state('track-a', false));
      await settle();
      expect(played).toEqual(['track-a']);
    });

    it('ignores another track still playing, such as the last Round’s before its pause lands', async () => {
      wait('track-b');

      player().emit('player_state_changed', state('track-a', false));
      await settle();

      expect(played).toEqual([]);
    });

    it('recognises the track when Spotify relinked it to another id for the Host’s market', async () => {
      wait('track-a');

      player().emit('player_state_changed', state('track-a-relinked', false, 'track-a'));
      await settle();

      expect(played).toEqual(['track-a']);
    });

    it('resolves at once when the track is already playing', async () => {
      player().emit('player_state_changed', state('track-a', false));

      wait('track-a');
      await settle();

      expect(played).toEqual(['track-a']);
    });

    it('ignores a state with no playback, which the SDK sends when playback moves elsewhere', async () => {
      wait('track-a');

      player().emit('player_state_changed', null);
      await settle();

      expect(played).toEqual([]);
    });
  });

  it('tries again on the next signed-in snapshot when the player could not connect', async () => {
    FakeSdkPlayer.connects = false;
    await connect();

    FakeSdkPlayer.connects = true;
    await connect();

    expect(FakeSdkPlayer.created).toHaveLength(2);
    expect(FakeSdkPlayer.created[1]?.connected).toBe(true);
  });

  it('tries again on the next signed-in snapshot when the SDK could not load', async () => {
    let loads = 0;
    audio = new SpotifyHostAudio(
      () => (++loads === 1 ? Promise.reject(new Error('Offline')) : Promise.resolve(FakeSdkPlayer)),
      globalThis.fetch,
      () => true,
    );

    await connect();
    await connect();

    expect(loads).toBe(2);
    expect(FakeSdkPlayer.created).toHaveLength(1);
  });

  it('keeps going when the player refuses a volume or an activation before it has connected', async () => {
    const unhandled: unknown[] = [];
    const record = (event: PromiseRejectionEvent) => unhandled.push(event.reason);
    window.addEventListener('unhandledrejection', record);
    await connect();
    FakeSdkPlayer.rejects = true;

    audio.setVolume(0.5);
    audio.unlock();
    await settle();
    window.removeEventListener('unhandledrejection', record);

    expect(unhandled).toEqual([]);
  });

  describe('the Themes', () => {
    /** Cloud – Lukrembo, one of the Reveal Theme's tracks. */
    const THEME = '5cZHn5iro8TInpLo0UyILQ';

    afterEach(() => {
      vi.useRealTimers();
    });

    async function ready(): Promise<void> {
      await connect();
      player().emit('ready', { device_id: 'device-1' });
      await settle();
    }

    it('asks the server to play the Theme’s track here, and tells what is heard once it plays', async () => {
      await ready();
      let heard: unknown;

      void audio.playTheme(THEME).then((details) => (heard = details));
      await settle();
      expect(requests).toContainEqual({
        url: '/api/spotify/theme',
        method: 'PUT',
        body: { trackId: THEME },
      });
      expect(heard).toBeUndefined();

      player().emit('player_state_changed', state(THEME, false));
      await settle();
      expect(heard).toEqual({
        title: `Title of ${THEME}`,
        artists: ['Moavii', 'Guest'],
        coverUrl: `https://i.scdn.co/${THEME}-640`,
      });
    });

    it('fails when the server can’t play it, so its file plays instead', async () => {
      await ready();
      themeStatus = 502;

      await expect(audio.playTheme(THEME)).rejects.toThrow();
    });

    it('fails before the Host signed in to Spotify, with no player to play it on', async () => {
      await expect(audio.playTheme(THEME)).rejects.toThrow();
      expect(requests.map(({ url }) => url)).not.toContain('/api/spotify/theme');
    });

    it('gives up on a track that doesn’t play in time, and pauses it so it never plays over the file', async () => {
      await ready();
      vi.useFakeTimers();

      const playing = audio.playTheme(THEME);
      const failed = expect(playing).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(5_000);

      await failed;
      expect(player().pauses).toBe(1);
    });

    it('pauses the Theme’s track should it start after it was given up on', async () => {
      await ready();
      vi.useFakeTimers();
      const playing = audio.playTheme(THEME);
      const failed = expect(playing).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(5_000);
      await failed;

      player().emit('player_state_changed', state(THEME, false));
      player().emit('player_state_changed', state('round-track', false));

      expect(player().pauses).toBe(2);
    });

    it('stops waiting for the Theme’s track once the Host Console no longer wants it', async () => {
      await ready();
      const cancel = new AbortController();

      const playing = audio.playTheme(THEME, cancel.signal);
      await settle();
      cancel.abort();

      await expect(playing).rejects.toThrow();
      expect(player().pauses).toBe(1);
    });

    describe('a Theme given up on while the server starts it', () => {
      const stops = () => requests.filter(({ method }) => method === 'DELETE');
      let answer: () => void;
      let silent: boolean;

      beforeEach(async () => {
        await ready();
        holdTheme = new Promise((resolve) => (answer = resolve));
        const cancel = new AbortController();
        const playing = audio.playTheme(THEME, cancel.signal);
        await settle();
        cancel.abort();
        await expect(playing).rejects.toThrow();
        silent = false;
      });

      it('is silent only once the server has stopped it', async () => {
        void audio.whenSilent().then(() => (silent = true));
        await settle();
        expect(silent).toBe(false);
        expect(stops()).toEqual([]);

        answer();
        await settle();

        expect(stops()).toHaveLength(1);
        expect(silent).toBe(true);
      });

      it('is not stopped once a Round’s track is awaited, as that would pause the Round', async () => {
        void audio.whenPlaying('round-track');

        answer();
        await settle();

        expect(stops()).toEqual([]);
      });
    });

    it('holds the next sound back 3 s at most for a Theme the server never answers for', async () => {
      await ready();
      holdTheme = new Promise(() => undefined);
      vi.useFakeTimers();
      const cancel = new AbortController();
      const playing = audio.playTheme(THEME, cancel.signal);
      const failed = expect(playing).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(0);
      cancel.abort();
      await failed;
      let silent = false;

      void audio.whenSilent().then(() => (silent = true));
      await vi.advanceTimersByTimeAsync(2_999);
      expect(silent).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(silent).toBe(true);
    });

    it('asks the server for nothing once the Host Console no longer wants the Theme', async () => {
      const cancel = new AbortController();
      audio.connect({ status: 'signedIn' });
      await settle();

      const playing = audio.playTheme(THEME, cancel.signal);
      cancel.abort();

      await expect(playing).rejects.toThrow();
      expect(requests.map(({ url }) => url)).not.toContain('/api/spotify/theme');
    });

    it('fades what plays out, pauses it, then sets the volume back for the next track', async () => {
      await ready();
      audio.setVolume(0.8);
      player().emit('player_state_changed', state(THEME, false));
      vi.useFakeTimers();
      let faded = false;

      void audio.fadeOut(500).then(() => (faded = true));
      await vi.advanceTimersByTimeAsync(250);
      expect(player().pauses).toBe(0);
      await vi.advanceTimersByTimeAsync(250);

      expect(faded).toBe(true);
      expect(player().pauses).toBe(1);
      const fade = player().volumes.slice(1);
      expect(fade.at(-2)).toBe(0);
      expect(fade.at(-1)).toBe(0.8);
      expect(fade.slice(0, -1)).toEqual([...fade.slice(0, -1)].sort((a, b) => b - a));
    });

    it('pauses a Theme still buffering as it fades out, as it would play on by itself', async () => {
      await ready();
      player().emit('player_state_changed', state(THEME, false));
      player().emit('player_state_changed', state(THEME, false, undefined, true));

      await audio.fadeOut(500);

      expect(player().pauses).toBe(1);
      await expect(audio.whenSilent()).resolves.toBeUndefined();
    });

    it('is not silent while a track buffers, until it pauses', async () => {
      await ready();
      player().emit('player_state_changed', state(THEME, false, undefined, true));
      let silent = false;

      void audio.whenSilent().then(() => (silent = true));
      await settle();
      expect(silent).toBe(false);

      player().emit('player_state_changed', state(THEME, true));
      await settle();
      expect(silent).toBe(true);
    });

    it('plays a Round on the track of a Theme given up on, without pausing it', async () => {
      await ready();
      themeStatus = 502;
      await expect(audio.playTheme(THEME)).rejects.toThrow();
      const pauses = player().pauses;
      let playing = false;

      void audio.whenPlaying(THEME).then(() => (playing = true));
      player().emit('player_state_changed', state(THEME, false));
      await settle();

      expect(playing).toBe(true);
      expect(player().pauses).toBe(pauses);
    });

    it('starts a Round on the faded Theme’s own track only once Spotify plays it anew', async () => {
      await ready();
      player().emit('player_state_changed', state(THEME, false));
      await audio.fadeOut(0);
      let playing = false;

      void audio.whenPlaying(THEME).then(() => (playing = true));
      await settle();
      expect(playing).toBe(false);

      player().emit('player_state_changed', state(THEME, false));
      await settle();
      expect(playing).toBe(true);
    });

    describe('when Spotify fails while a Theme plays', () => {
      let lost: number;

      beforeEach(async () => {
        lost = 0;
        await ready();
        const playing = audio.playTheme(THEME, undefined, () => lost++);
        await settle();
        player().emit('player_state_changed', state(THEME, false));
        await playing;
      });

      it.each<[string, SdkErrorEvent | 'not_ready']>([
        ['it goes offline', 'not_ready'],
        ['it refuses its token', 'authentication_error'],
      ])('disconnects it, then says once that it is lost, when %s', async (_, event) => {
        const payload = event === 'not_ready' ? { device_id: 'device-1' } : { message: 'Oops' };

        player().emit(event, payload);
        player().emit(event, payload);
        await settle();

        expect(player().disconnected).toBe(true);
        expect(lost).toBe(1);
        await expect(audio.whenSilent()).resolves.toBeUndefined();
      });

      it('pauses it, then says once that it is lost, when the track fails', async () => {
        player().emit('playback_error', { message: 'Oops' });
        player().emit('playback_error', { message: 'Oops' });
        await settle();

        expect(player().pauses).toBe(1);
        expect(lost).toBe(1);
        await expect(audio.whenSilent()).resolves.toBeUndefined();
      });

      it('is not silent while the failed track can’t be paused, until it pauses by itself', async () => {
        FakeSdkPlayer.rejects = true;
        let silent = false;

        player().emit('playback_error', { message: 'Oops' });
        void audio.whenSilent().then(() => (silent = true));
        await settle();
        expect(lost).toBe(1);
        expect(silent).toBe(false);

        player().emit('player_state_changed', state(THEME, true));
        await settle();
        expect(silent).toBe(true);
      });

      it('loses nothing once the Theme has faded out', async () => {
        await audio.fadeOut(0);

        player().emit('playback_error', { message: 'Oops' });
        await settle();

        expect(lost).toBe(0);
      });
    });

    it('is silent at once when nothing plays here', async () => {
      await ready();

      await expect(audio.whenSilent()).resolves.toBeUndefined();
    });

    it('disconnects a player that fails during a Round, so its track is silent at the Reveal', async () => {
      await ready();
      player().emit('player_state_changed', state('round-track', false));

      player().emit('authentication_error', { message: 'Oops' });

      expect(player().disconnected).toBe(true);
      await expect(audio.whenSilent()).resolves.toBeUndefined();
    });

    it('is silent once the track playing here pauses', async () => {
      await ready();
      player().emit('player_state_changed', state('round-track', false));
      let silent = false;

      void audio.whenSilent().then(() => (silent = true));
      await settle();
      expect(silent).toBe(false);

      player().emit('player_state_changed', state('round-track', true));
      await settle();
      expect(silent).toBe(true);
    });
  });

  it('plays at the volume the Host set before the player was created', async () => {
    audio.setVolume(0.4);

    await connect();

    expect(player().options.volume).toBe(0.4);
  });

  it('sets the player’s volume without pausing it', async () => {
    await connect();

    audio.setVolume(0.25);

    expect(player().volumes).toEqual([0.25]);
  });

  it('activates the player within the Host’s click, so the browser lets it play', async () => {
    await connect();

    audio.unlock();

    expect(player().activations).toBe(1);
  });

  describe('when Spotify fails in the Host Console', () => {
    it('says Blindspot needs Spotify Premium when Spotify refuses the Host’s account', async () => {
      await connect();
      expect(audio.failure()).toBeNull();

      player().emit('account_error', {
        message: 'This functionality is restricted to premium users only',
      });

      expect(audio.failure()).toBe('premium');
    });

    it('says this browser can’t play Spotify when the SDK can’t start in it', async () => {
      await connect();

      player().emit('initialization_error', { message: 'Failed to initialize player' });

      expect(audio.failure()).toBe('browser');
    });

    it('says so without loading the SDK when the page is not a secure context, as on a LAN IP', async () => {
      let loads = 0;
      audio = new SpotifyHostAudio(
        () => {
          loads++;
          return Promise.resolve(FakeSdkPlayer);
        },
        globalThis.fetch,
        () => false,
      );

      await connect();

      expect(loads).toBe(0);
      expect(audio.failure()).toBe('browser');
    });

    it.each<[string, SdkErrorEvent | 'not_ready', string]>([
      ['Spotify refuses its token', 'authentication_error', 'Spotify signed out this tab.'],
      ['it goes offline', 'not_ready', 'Spotify went offline in this tab.'],
    ])('stops the music, with why, when %s', async (_, event, reason) => {
      const stops: string[] = [];
      audio.onStop((stopped) => stops.push(stopped));
      await connect();

      player().emit(event, event === 'not_ready' ? { device_id: 'device-1' } : { message: 'Oops' });
      player().emit(event, event === 'not_ready' ? { device_id: 'device-1' } : { message: 'Oops' });

      expect(stops).toEqual([reason]);
      expect(audio.failure()).toBeNull();
    });
  });

  describe('reconnect', () => {
    let stops: string[];
    const latest = () => FakeSdkPlayer.created.at(-1)!;
    const reconnect = () => {
      let ready: boolean | undefined;
      void audio.reconnect().then((result) => (ready = result));
      return () => ready;
    };

    beforeEach(async () => {
      stops = [];
      audio.onStop((reason) => stops.push(reason));
      await connect();
      player().emit('ready', { device_id: 'device-1' });
      await settle();
    });

    it('keeps a player still working', async () => {
      const ready = reconnect();
      await settle();

      expect(ready()).toBe(true);
      expect(FakeSdkPlayer.created).toHaveLength(1);
    });

    it('replaces a player that stopped, and is ready once the new device is reported', async () => {
      player().emit('authentication_error', { message: 'Invalid token scopes.' });

      const ready = reconnect();
      await settle();
      expect(player().disconnected).toBe(true);
      expect(FakeSdkPlayer.created).toHaveLength(2);
      expect(ready()).toBeUndefined();

      latest().emit('ready', { device_id: 'device-2' });
      await settle();

      expect(ready()).toBe(true);
      expect(requests.at(-1)?.body).toEqual({ deviceId: 'device-2' });
    });

    it('ignores the replaced player, which goes offline as it disconnects', async () => {
      player().emit('not_ready', { device_id: 'device-1' });
      reconnect();
      await settle();

      player().emit('not_ready', { device_id: 'device-1' });

      expect(stops).toEqual(['Spotify went offline in this tab.']);
    });

    it('stops the music again when the new player fails too', async () => {
      player().emit('authentication_error', { message: 'Invalid token scopes.' });

      const ready = reconnect();
      await settle();
      latest().emit('authentication_error', { message: 'Invalid token scopes.' });
      await settle();

      expect(ready()).toBe(false);
      expect(stops).toEqual(['Spotify signed out this tab.', 'Spotify signed out this tab.']);
    });

    it('stops the music again when the new player can’t connect', async () => {
      player().emit('not_ready', { device_id: 'device-1' });
      FakeSdkPlayer.connects = false;

      const ready = reconnect();
      await settle();

      expect(ready()).toBe(false);
      expect(stops.at(-1)).toBe('Spotify could not start playing in this tab.');
    });

    it('tries a new player after Spotify refused the account, and forgets the refusal', async () => {
      player().emit('account_error', { message: 'Premium required' });

      reconnect();
      await settle();

      expect(FakeSdkPlayer.created).toHaveLength(2);
      expect(audio.failure()).toBeNull();
    });

    it('stops the music again when the new player can’t get a token from the server', async () => {
      player().emit('authentication_error', { message: 'Invalid token scopes.' });
      tokenStatus = 500;

      const ready = reconnect();
      await settle();
      void latest().token();
      await settle();

      expect(ready()).toBe(false);
      expect(stops.at(-1)).toBe('Spotify could not start playing in this tab.');
    });

    it('gives up on a new player Spotify never readies, so Reconnect never hangs', async () => {
      player().emit('authentication_error', { message: 'Invalid token scopes.' });
      vi.useFakeTimers();
      try {
        const ready = reconnect();
        await vi.advanceTimersByTimeAsync(19_000);
        expect(ready()).toBeUndefined();

        await vi.advanceTimersByTimeAsync(1_000);

        expect(ready()).toBe(false);
        expect(stops.at(-1)).toBe('Spotify could not start playing in this tab.');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('plays nothing on a track failing in Spotify’s player: the server skips the track', async () => {
    const stops: string[] = [];
    audio.onStop((reason) => stops.push(reason));
    await connect();

    player().emit('playback_error', { message: 'Failed to play the track' });

    expect(stops).toEqual([]);
  });

  it('readies a first player that Spotify never readies on the next signed-in snapshot', async () => {
    vi.useFakeTimers();
    try {
      audio.connect({ status: 'signedIn' });
      await vi.advanceTimersByTimeAsync(20_000);

      audio.connect({ status: 'signedIn' });
      await vi.advanceTimersByTimeAsync(0);

      expect(FakeSdkPlayer.created).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
