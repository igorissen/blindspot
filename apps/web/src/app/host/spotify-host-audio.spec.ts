import {
  SpotifyHostAudio,
  type SdkPlayer,
  type SdkPlayerOptions,
  type SdkPlaybackState,
} from './spotify-host-audio';

/** Stands in for the Web Playback SDK's `Spotify.Player`, which a spec drives as Spotify would. */
class FakeSdkPlayer implements SdkPlayer {
  static created: FakeSdkPlayer[] = [];
  readonly volumes: number[] = [];
  activations = 0;
  connected = false;
  private readonly listeners = new Map<string, ((payload: never) => void)[]>();

  constructor(readonly options: SdkPlayerOptions) {
    FakeSdkPlayer.created.push(this);
  }

  connect(): Promise<boolean> {
    this.connected = true;
    return Promise.resolve(true);
  }

  addListener(event: string, listener: (payload: never) => void): boolean {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return true;
  }

  setVolume(volume: number): Promise<void> {
    this.volumes.push(volume);
    return Promise.resolve();
  }

  activateElement(): Promise<void> {
    this.activations++;
    return Promise.resolve();
  }

  /** Fires an SDK event, as Spotify does. */
  emit(event: 'ready', payload: { device_id: string }): void;
  emit(event: 'player_state_changed', payload: SdkPlaybackState | null): void;
  emit(event: string, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(payload as never);
  }

  /** Asks for an access token, as the SDK does whenever it connects. */
  token(): Promise<string> {
    return new Promise((resolve) => this.options.getOAuthToken(resolve));
  }
}

/** A playback state from the SDK, playing `trackId` or paused on it, optionally relinked from another id. */
function state(trackId: string, paused: boolean, linkedFrom?: string): SdkPlaybackState {
  return {
    paused,
    track_window: {
      current_track: { id: trackId, linked_from: { id: linkedFrom ?? null } },
    },
  };
}

/** Resolves once every pending promise callback has run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('the Host Console’s Spotify audio', () => {
  let requests: { url: string; method: string; body: unknown }[];
  let audio: SpotifyHostAudio;

  const player = () => {
    const [created] = FakeSdkPlayer.created;
    if (!created) throw new Error('No Web Playback SDK player was created');
    return created;
  };

  beforeEach(() => {
    FakeSdkPlayer.created = [];
    requests = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = String(input);
      requests.push({
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      return url === '/api/spotify/token'
        ? Response.json({ accessToken: 'BQAccessToken' })
        : new Response(null, { status: 204 });
    };
    audio = new SpotifyHostAudio(() => Promise.resolve(FakeSdkPlayer), fetch);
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
});
