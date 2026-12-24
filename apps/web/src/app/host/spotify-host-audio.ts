import type { SignIn } from '@blindspot/shared';
import type { HostAudio } from './host-audio';

/** Spotify's Web Playback SDK, loaded only by the Host Console (ADR 0002): phones never fetch it. */
const SDK_URL = 'https://sdk.scdn.co/spotify-player.js';

/** The parts of the Web Playback SDK's `Spotify.Player` options Blindspot sets. */
export interface SdkPlayerOptions {
  name: string;
  getOAuthToken: (provide: (accessToken: string) => void) => void;
  volume: number;
  /** Off, so the operating system's media controls never show the track (ADR 0002). */
  enableMediaSession: boolean;
}

/** The part of a Web Playback SDK playback state Blindspot reads. */
export interface SdkPlaybackState {
  paused: boolean;
  /** True while the track buffers after a play, before it is heard. */
  loading: boolean;
  track_window: {
    current_track: {
      id: string | null;
      /** The id the track was asked for by, when Spotify relinked it for the Host's market. */
      linked_from: { id: string | null };
    };
  };
}

/** The parts of the Web Playback SDK's `Spotify.Player` Blindspot uses. */
export interface SdkPlayer {
  connect(): Promise<boolean>;
  addListener(event: 'ready', listener: (device: { device_id: string }) => void): boolean;
  addListener(
    event: 'player_state_changed',
    listener: (state: SdkPlaybackState | null) => void,
  ): boolean;
  setVolume(volume: number): Promise<void>;
  activateElement(): Promise<void>;
}

export type SdkPlayerClass = new (options: SdkPlayerOptions) => SdkPlayer;

declare global {
  interface Window {
    Spotify?: { Player: SdkPlayerClass };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

/** The Web Playback SDK script loading or loaded, so it is added to the page once. */
let loading: Promise<SdkPlayerClass> | undefined;

/** Loads the Web Playback SDK script once, and resolves with its `Spotify.Player`; a failed load is tried again next time. */
export function loadWebPlaybackSdk(): Promise<SdkPlayerClass> {
  loading ??= new Promise<SdkPlayerClass>((resolve, reject) => {
    const ready = () =>
      window.Spotify
        ? resolve(window.Spotify.Player)
        : reject(new Error('The Web Playback SDK loaded without Spotify.Player'));
    if (window.Spotify) return ready();
    window.onSpotifyWebPlaybackSDKReady = ready;
    const script = document.createElement('script');
    script.src = SDK_URL;
    script.onerror = () => reject(new Error(`Could not load ${SDK_URL}`));
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

/**
 * The Host Console's audio when the server runs Spotify: a Web Playback SDK player registered as the
 * "Blindspot" device (ADR 0002). The server starts and pauses each track on that device through the
 * Web API; this hands the player the Host's access token, reports the device, and tells when the
 * Round's track is playing. The volume is the player's own, so the slider never waits on Spotify.
 */
export class SpotifyHostAudio implements HostAudio {
  private player: SdkPlayer | undefined;
  private connecting = false;
  private volume = 1;
  /** The ids of the track heard here now, as asked for and as Spotify relinked it: none while paused or loading. */
  private playing = new Set<string>();
  private readonly waits = new Set<{ trackId: string; resolve: () => void }>();

  constructor(
    private readonly loadSdk: () => Promise<SdkPlayerClass> = loadWebPlaybackSdk,
    private readonly fetch: typeof globalThis.fetch = globalThis.fetch.bind(globalThis),
  ) {}

  /**
   * Creates and connects the player once the Host has signed in to Spotify: it needs their token. A
   * player that fails to start is tried again on the next signed-in snapshot.
   */
  connect(signIn: SignIn): void {
    if (signIn.status !== 'signedIn' || this.connecting) return;
    this.connecting = true;
    this.loadSdk()
      .then((Player) => {
        const player = new Player({
          name: 'Blindspot',
          enableMediaSession: false,
          volume: this.volume,
          getOAuthToken: (provide) => {
            this.accessToken().then(provide, (error: unknown) =>
              console.error('Could not get a Spotify access token for the player', error),
            );
          },
        });
        player.addListener('ready', ({ device_id }) => this.reportDevice(device_id));
        player.addListener('player_state_changed', (state) => this.heard(state));
        this.player = player;
        return player.connect();
      })
      .then((connected) => {
        if (!connected) throw new Error('The Web Playback SDK could not connect');
      })
      // Telling the Host why the player can't start comes with #60.
      .catch((error: unknown) => {
        this.player = undefined;
        this.connecting = false;
        console.error('The Spotify player failed to start', error);
      });
  }

  unlock(): void {
    this.player
      ?.activateElement()
      .catch((error: unknown) => console.error('Could not activate the Spotify player', error));
  }

  setVolume(volume: number): void {
    this.volume = volume;
    this.player
      ?.setVolume(volume)
      .catch((error: unknown) => console.error('Could not set the Spotify player’s volume', error));
  }

  whenPlaying(trackId: string): Promise<void> {
    if (this.playing.has(trackId)) return Promise.resolve();
    return new Promise((resolve) => this.waits.add({ trackId, resolve }));
  }

  /** Notes what plays here now, and settles the waits for it. */
  private heard(state: SdkPlaybackState | null): void {
    if (!state || state.paused || state.loading) {
      this.playing = new Set();
      return;
    }
    const { id, linked_from } = state.track_window.current_track;
    this.playing = new Set([id, linked_from.id].filter((trackId) => trackId !== null));
    for (const wait of this.waits) {
      if (!this.playing.has(wait.trackId)) continue;
      this.waits.delete(wait);
      wait.resolve();
    }
  }

  private async accessToken(): Promise<string> {
    const response = await this.fetch('/api/spotify/token');
    if (!response.ok) throw new Error(`The server answered ${response.status} for the token`);
    const { accessToken } = (await response.json()) as { accessToken: string };
    return accessToken;
  }

  private reportDevice(deviceId: string): void {
    this.fetch('/api/spotify/device', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    })
      .then((response) => {
        if (!response.ok) throw new Error(`The server answered ${response.status}`);
      })
      .catch((error: unknown) => console.error('Could not report the Spotify device', error));
  }
}
