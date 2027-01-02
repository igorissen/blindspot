import { signal } from '@angular/core';
import type { SignIn, TrackDetails } from '@blindspot/shared';
import { fadeVolume, sleep, unlessAborted } from './fade';
import type { HostAudio, HostAudioFailure } from './host-audio';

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
      name: string;
      artists: { name: string }[];
      /** The album's covers, widest first. */
      album: { images: { url: string }[] };
    };
  };
}

/**
 * The Web Playback SDK's error events, each with a `{ message }`: the browser can't play Spotify
 * (`initialization_error`), the token was refused (`authentication_error`), the account isn't
 * Premium (`account_error`), or a track failed to play (`playback_error`).
 */
export type SdkErrorEvent =
  'initialization_error' | 'authentication_error' | 'account_error' | 'playback_error';

/** The parts of the Web Playback SDK's `Spotify.Player` Blindspot uses. */
export interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(
    event: 'ready' | 'not_ready',
    listener: (device: { device_id: string }) => void,
  ): boolean;
  addListener(event: SdkErrorEvent, listener: (error: { message: string }) => void): boolean;
  addListener(
    event: 'player_state_changed',
    listener: (state: SdkPlaybackState | null) => void,
  ): boolean;
  setVolume(volume: number): Promise<void>;
  pause(): Promise<void>;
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
 * Why each SDK event that stops the music did, for the Host: what Blindspot sees doesn't tell
 * whether *Sign in again* or *Reconnect* fixes it, so the banner offers both. A `playback_error`
 * is one track failing, which the server skips once its playback timeout passes: it stops nothing.
 */
const STOP_REASONS: Readonly<Record<'authentication_error' | 'not_ready', string>> = {
  authentication_error: 'Spotify signed out this tab.',
  not_ready: 'Spotify went offline in this tab.',
};

/** Why a reconnect's new player failed to start, when Spotify said nothing more. */
const START_FAILED = 'Spotify could not start playing in this tab.';

/**
 * How long a new player has to report its device before it is given up on: Spotify says nothing
 * when it never readies one, so *Reconnect* would wait for ever.
 */
const READY_TIMEOUT_MS = 20_000;

/**
 * How long a Theme's track has to start playing here once the server took the play: past it, the
 * Theme's file plays instead.
 */
const THEME_START_TIMEOUT_MS = 5_000;

/** How long a player that failed has to pause the Theme it lost, before the Theme's file plays. */
const LOST_THEME_PAUSE_MS = 1_000;

/** One Web Playback SDK player, from its creation until it stops or a reconnect replaces it. */
interface Connection {
  player: SdkPlayer | undefined;
  /** Whether it stopped or failed: it plays nothing more, and a reconnect replaces it. */
  ended: boolean;
  /** Whether a reconnect created it: one that fails to start then stops the music. */
  fromReconnect: boolean;
  /** Resolves with `true` once its device is reported, or `false` once it ended first. */
  ready: Promise<boolean>;
  settle: (ready: boolean) => void;
}

/**
 * The Host Console's audio when the server runs Spotify: a Web Playback SDK player registered as the
 * "Blindspot" device (ADR 0002). The server starts and pauses each track on that device through the
 * Web API; this hands the player the Host's access token, reports the device, and tells when the
 * Round's track is playing. The volume is the player's own, so the slider never waits on Spotify.
 * A refused account or an unsupported browser is a `failure`; a player that stops mid-Session
 * stops the music, and a reconnect replaces it.
 */
export class SpotifyHostAudio implements HostAudio {
  private readonly failed = signal<HostAudioFailure | null>(null);
  readonly failure = this.failed.asReadonly();
  private connection: Connection | undefined;
  private signedIn = false;
  private volume = 1;
  /** The ids of the track heard here now, as asked for and as Spotify relinked it: none while paused or loading. */
  private playing = new Set<string>();
  /** What is heard here now, as the Host Console shows it: `null` while nothing is. */
  private heardTrack: TrackDetails | null = null;
  private readonly waits = new Set<{ trackId: string; resolve: () => void }>();
  /** Whether nothing plays here, nor buffers to play on by itself. */
  private silent = true;
  /** Waits for nothing to play here. */
  private readonly silenceWaits = new Set<() => void>();
  /**
   * The Theme's track given up on, which the server may still start late: paused if it does, so it
   * never plays over the Theme's file. Forgotten once a Round's track is awaited, which replaces the
   * Theme and may be the same track.
   */
  private abandonedTheme: string | null = null;
  /** The Theme playing here, until it fades out, is lost or a Round's track is awaited. */
  private theme: { trackId: string; onLost: (() => void) | undefined } | null = null;
  private readonly stopListeners: ((reason: string) => void)[] = [];

  constructor(
    private readonly loadSdk: () => Promise<SdkPlayerClass> = loadWebPlaybackSdk,
    private readonly fetch: typeof globalThis.fetch = globalThis.fetch.bind(globalThis),
    /**
     * Whether the page is a secure context, which the SDK's Encrypted Media Extensions need: the
     * Host Console at 127.0.0.1 is one, a LAN IP over plain HTTP is not (ADR 0002).
     */
    private readonly secureContext: () => boolean = () => window.isSecureContext,
  ) {}

  /**
   * Creates and connects the player once the Host has signed in to Spotify: it needs their token. A
   * player that fails to start is tried again on the next signed-in snapshot.
   */
  connect(signIn: SignIn): void {
    if (signIn.status !== 'signedIn' || this.connection) return;
    this.signedIn = true;
    this.start(false);
  }

  onStop(listener: (reason: string) => void): void {
    this.stopListeners.push(listener);
  }

  /**
   * Replaces a player that stopped or failed with a new one, resolving once its device is reported;
   * a player still working is kept. Before the Host signed in there is no player to ready.
   */
  reconnect(): Promise<boolean> {
    const current = this.connection;
    if (!this.signedIn) return Promise.resolve(true);
    if (current && !current.ended) return current.ready;
    current?.player?.disconnect();
    this.failed.set(null);
    return this.start(true).ready;
  }

  unlock(): void {
    this.connection?.player
      ?.activateElement()
      .catch((error: unknown) => console.error('Could not activate the Spotify player', error));
  }

  setVolume(volume: number): void {
    this.volume = volume;
    this.connection?.player
      ?.setVolume(volume)
      .catch((error: unknown) => console.error('Could not set the Spotify player’s volume', error));
  }

  whenPlaying(trackId: string): Promise<void> {
    this.abandonedTheme = null;
    this.theme = null;
    if (this.playing.has(trackId)) return Promise.resolve();
    return new Promise((resolve) => this.waits.add({ trackId, resolve }));
  }

  /**
   * Asks the server to play the Theme's track on this player's device, on repeat, and resolves with
   * what is heard once it plays. It rejects when there is no ready player, the server can't play it,
   * it doesn't play within `THEME_START_TIMEOUT_MS`, or `signal` aborts: the player is paused then,
   * and the track is paused again should it start late, so it never plays over the Theme's file.
   */
  async playTheme(
    trackId: string,
    signal?: AbortSignal,
    onLost?: () => void,
  ): Promise<TrackDetails> {
    this.abandonedTheme = null;
    this.theme = null;
    const connection = this.connection;
    if (!connection || connection.ended || !(await unlessAborted(connection.ready, signal))) {
      throw new Error('No Spotify player is ready to play the Theme');
    }
    try {
      const response = await unlessAborted(
        this.fetch('/api/spotify/theme', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ trackId }),
        }),
        signal,
      );
      if (!response.ok) throw new Error(`The server answered ${response.status} for the Theme`);
      if (!this.playing.has(trackId)) {
        await unlessAborted(this.within(THEME_START_TIMEOUT_MS, trackId), signal);
      }
    } catch (error) {
      this.abandonedTheme = trackId;
      await this.pausePlayer();
      throw error;
    }
    if (!this.heardTrack) throw new Error('Spotify reported the Theme’s track without its details');
    this.theme = { trackId, onLost };
    return this.heardTrack;
  }

  /**
   * Fades what plays here out over `ms`, pauses it, then sets the volume back for the next track. A
   * track buffering has nothing to fade, but is paused all the same: it would play on by itself.
   */
  async fadeOut(ms: number): Promise<void> {
    this.theme = null;
    const player = this.connection?.ended ? undefined : this.connection?.player;
    if (!player) return;
    if (this.playing.size > 0) {
      await fadeVolume(ms, this.volume, (volume) =>
        player.setVolume(volume).catch(() => undefined),
      );
    }
    await this.pausePlayer();
    await player
      .setVolume(this.volume)
      .catch((error: unknown) => console.error('Could not set the Spotify player’s volume', error));
  }

  whenSilent(): Promise<void> {
    if (this.silent) return Promise.resolve();
    return new Promise((resolve) => this.silenceWaits.add(resolve));
  }

  /** Resolves once `trackId` plays here, and rejects once `ms` pass first. */
  private within(ms: number, trackId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const wait = {
        trackId,
        resolve: () => {
          clearTimeout(timeout);
          resolve();
        },
      };
      const timeout = setTimeout(() => {
        this.waits.delete(wait);
        reject(new Error(`Spotify never played the Theme’s track ${trackId}`));
      }, ms);
      this.waits.add(wait);
    });
  }

  private async pausePlayer(): Promise<void> {
    try {
      await this.connection?.player?.pause();
      this.hearNothing();
    } catch (error) {
      console.error('Could not pause the Spotify player', error);
    }
  }

  /**
   * Spotify failed while a Theme plays here: pauses whatever of it still plays, as a player signed
   * out may play on what it has buffered, then tells so, for the Theme's file to play instead.
   */
  private loseTheme(): void {
    if (!this.theme) return;
    const { trackId, onLost } = this.theme;
    this.theme = null;
    this.abandonedTheme = trackId;
    void Promise.race([this.pausePlayer(), sleep(LOST_THEME_PAUSE_MS)]).then(onLost);
  }

  /** Loads the SDK if need be, then creates and connects a player as the current connection. */
  private start(fromReconnect: boolean): Connection {
    let settle!: (ready: boolean) => void;
    const ready = new Promise<boolean>((resolve) => (settle = resolve));
    const connection: Connection = {
      player: undefined,
      ended: false,
      fromReconnect,
      ready,
      settle,
    };
    this.connection = connection;
    const timeout = setTimeout(
      () => this.abandon(connection, new Error('Spotify never readied the player')),
      READY_TIMEOUT_MS,
    );
    void ready.then(() => clearTimeout(timeout));
    this.hearNothing();
    if (!this.secureContext()) {
      this.fail(connection, 'browser', 'The page is not a secure context');
      return connection;
    }
    this.loadSdk()
      .then((Player) => {
        const player = new Player({
          name: 'Blindspot',
          enableMediaSession: false,
          volume: this.volume,
          getOAuthToken: (provide) => {
            this.accessToken().then(provide, (error: unknown) => this.abandon(connection, error));
          },
        });
        const current = () => this.connection === connection && !connection.ended;
        player.addListener('ready', ({ device_id }) => {
          if (current()) this.reportDevice(connection, device_id);
        });
        player.addListener('player_state_changed', (state) => {
          if (current()) this.heard(state);
        });
        player.addListener('account_error', ({ message }) => {
          if (current()) this.fail(connection, 'premium', message);
        });
        player.addListener('initialization_error', ({ message }) => {
          if (current()) this.fail(connection, 'browser', message);
        });
        player.addListener('authentication_error', ({ message }) =>
          this.stop(connection, STOP_REASONS.authentication_error, message),
        );
        player.addListener('playback_error', ({ message }) => {
          console.error('Spotify failed to play a track', message);
          if (current()) this.loseTheme();
        });
        player.addListener('not_ready', ({ device_id }) =>
          this.stop(connection, STOP_REASONS.not_ready, `Device ${device_id} went offline`),
        );
        connection.player = player;
        return player.connect();
      })
      .then((connected) => {
        if (!connected) throw new Error('The Web Playback SDK could not connect');
      })
      .catch((error: unknown) => this.abandon(connection, error));
    return connection;
  }

  /**
   * Gives up on `connection`, which failed to start: one a reconnect created stops the music again;
   * a first one is tried again on the next signed-in snapshot.
   */
  private abandon(connection: Connection, error: unknown): void {
    if (connection.fromReconnect) return this.stop(connection, START_FAILED, error);
    if (this.connection !== connection || connection.ended) return;
    console.error('The Spotify player failed to start', error);
    this.end(connection);
    this.connection = undefined;
  }

  /** Ends `connection` for good, until a reconnect: the Host must fix `failure` outside Blindspot. */
  private fail(connection: Connection, failure: HostAudioFailure, detail: string): void {
    console.error(`The Spotify player can’t start: ${failure}`, detail);
    this.end(connection);
    this.failed.set(failure);
  }

  /** Stops the music once for `connection`, the current one, telling the listeners why. */
  private stop(connection: Connection, reason: string, detail: unknown): void {
    if (this.connection !== connection || connection.ended) return;
    console.error(`The Spotify player stopped: ${reason}`, detail);
    this.end(connection);
    this.hearNothing();
    this.loseTheme();
    for (const listener of this.stopListeners) listener(reason);
  }

  /** Marks `connection` as playing nothing more, and settles its wait for a device. */
  private end(connection: Connection): void {
    connection.ended = true;
    connection.settle(false);
  }

  /** Notes what plays here now, and settles the waits for it. */
  private heard(state: SdkPlaybackState | null): void {
    if (!state || state.paused) return this.hearNothing();
    this.silent = false;
    if (state.loading) {
      this.playing = new Set();
      this.heardTrack = null;
      return;
    }
    const { id, linked_from, name, artists, album } = state.track_window.current_track;
    this.playing = new Set([id, linked_from.id].filter((trackId) => trackId !== null));
    if (this.abandonedTheme !== null && this.playing.has(this.abandonedTheme)) {
      void this.pausePlayer();
      this.playing = new Set();
      return;
    }
    this.heardTrack = {
      title: name,
      artists: artists.map((artist) => artist.name),
      coverUrl: album.images[0]?.url ?? null,
    };
    for (const wait of this.waits) {
      if (!this.playing.has(wait.trackId)) continue;
      this.waits.delete(wait);
      wait.resolve();
    }
  }

  /** Notes that nothing plays here, and settles the waits for silence. */
  private hearNothing(): void {
    this.playing = new Set();
    this.heardTrack = null;
    this.silent = true;
    for (const resolve of this.silenceWaits) resolve();
    this.silenceWaits.clear();
  }

  private async accessToken(): Promise<string> {
    const response = await this.fetch('/api/spotify/token');
    if (!response.ok) throw new Error(`The server answered ${response.status} for the token`);
    const { accessToken } = (await response.json()) as { accessToken: string };
    return accessToken;
  }

  /** Reports `connection`'s device to the server, which then plays Rounds on it: it is ready then. */
  private reportDevice(connection: Connection, deviceId: string): void {
    this.fetch('/api/spotify/device', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    })
      .then((response) => {
        if (!response.ok) throw new Error(`The server answered ${response.status}`);
        connection.settle(true);
      })
      .catch((error: unknown) => this.abandon(connection, error));
  }
}
