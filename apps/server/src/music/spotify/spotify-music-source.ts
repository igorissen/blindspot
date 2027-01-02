import type { PlaylistSummary, SignIn } from '@blindspot/shared';
import { Logger } from '@nestjs/common';
import { stackOf } from '../../errors.js';
import {
  type LoadedPlaylist,
  type MusicSource,
  MusicSourceError,
  type PlaylistItem,
} from '../music-source.js';
import type { SpotifyAuth } from './spotify-auth.js';
import { SPOTIFY_THEME_TRACKS } from './theme-tracks.js';

const API = 'https://api.spotify.com/v1';

/** Whether Spotify's own account owns the Playlist, as it does its editorial and algorithmic ones. */
function isSpotifyOwned(owner: { id: string }): boolean {
  return owner.id === 'spotify';
}

const SPOTIFY_OWNED =
  'Spotify doesn’t let apps read its own Playlists: copy the tracks into one of yours.';
const PLAYLIST_NOT_FOUND =
  'Spotify can’t find this Playlist. Check the link, and that the Playlist is public or yours.';
const NOT_A_PLAYLIST_LINK =
  'That isn’t a Spotify Playlist link. Copy it from Share › Copy link to playlist.';
const PREMIUM_REQUIRED = 'Blindspot needs Spotify Premium.';
const NO_DEVICE = 'The Host Console’s player isn’t ready. Reload the Host Console.';
/**
 * How long a play waits for the Host Console to report its device: a play right after a reload,
 * such as the Host's *Click to resume music*, can come before the new Web Playback SDK player is
 * ready. It gives up well within the Session's playback timeout (5 s), so a play never lands after
 * the server has skipped its track.
 */
const DEVICE_WAIT_MS = 3_000;

/**
 * Spotify behind the `MusicSource` seam (ADR 0001): the Host's Playlists through the Web API, and
 * playback on the Web Playback SDK device the Host Console runs (ADR 0002).
 */
export class SpotifyMusicSource implements MusicSource {
  readonly themeTracks = SPOTIFY_THEME_TRACKS;
  /** The Host Console's "Blindspot" device, once it has reported one. */
  private deviceId: string | null = null;
  /** Plays waiting for the Host Console to report its device. */
  private readonly waitingForDevice = new Set<(deviceId: string) => void>();
  /** Whether a Theme left the device repeating its track: the next Round's play turns it off. */
  private repeating = false;

  constructor(
    private readonly auth: SpotifyAuth,
    private readonly fetch: typeof globalThis.fetch,
    private readonly logger: Pick<Logger, 'error'> = new Logger('Spotify'),
  ) {}

  signIn(): SignIn {
    return this.auth.signIn();
  }

  /** The Host's own and followed Playlists, from every page of `/me/playlists`. */
  async listPlaylists(): Promise<PlaylistSummary[]> {
    const playlists = await this.everyPage<SimplifiedPlaylist>(`${API}/me/playlists?limit=50`);
    return playlists.map(({ id, name, owner, items }) => ({
      id,
      name,
      itemCount: items?.total ?? null,
      unavailableReason: isSpotifyOwned(owner) ? SPOTIFY_OWNED : null,
    }));
  }

  /**
   * Every item of one Playlist, from its id or a link the Host pasted, from every page, as playable in the Host's
   * market (`market=from_token`). Episodes come back as episodes, not as tracks.
   */
  async loadPlaylist(reference: string): Promise<LoadedPlaylist> {
    const playlistId = playlistIdFrom(reference);
    const details = await this.get<PlaylistDetails>(
      `${API}/playlists/${playlistId}?fields=id,name,owner(id)`,
    ).catch((error: unknown) => {
      throw error instanceof SpotifyApiError && error.status === 404
        ? new MusicSourceError(PLAYLIST_NOT_FOUND)
        : error;
    });
    if (isSpotifyOwned(details.owner)) throw new MusicSourceError(SPOTIFY_OWNED);
    const items = await this.everyPage<SpotifyPlaylistItem>(
      `${API}/playlists/${playlistId}/items?market=from_token&additional_types=episode&limit=50`,
    );
    return { id: details.id, name: details.name, items: items.map(toPlaylistItem) };
  }

  /**
   * Plays on the Web Playback SDK device the Host Console reported last: each reload of it starts
   * a new device. Plays waiting for a device go to this one.
   */
  useDevice(deviceId: string): void {
    this.deviceId = deviceId;
    for (const resume of this.waitingForDevice) resume(deviceId);
    this.waitingForDevice.clear();
  }

  /**
   * Starts the track on the Host Console's device, `offsetMs` into it, once any Theme's repeat is
   * off: a Round's track never repeats. Turning it off failing is logged and tried again next time:
   * a Theme never fails a Round's track.
   */
  async play(trackId: string, offsetMs: number): Promise<void> {
    const deviceId = await this.device();
    if (this.repeating) {
      await this.send(`${API}/me/player/repeat?state=off&device_id=${encodeURIComponent(deviceId)}`)
        .then(() => (this.repeating = false))
        .catch((error: unknown) =>
          this.logger.error('Spotify failed to turn off the Theme’s repeat', stackOf(error)),
        );
    }
    await this.startTrack(deviceId, trackId, offsetMs);
  }

  /**
   * Plays a Theme's track on the Host Console's device, whole, from its start, on repeat (ADR 0006).
   * The Host Console asks for it between Rounds: the Session core never sees it, so it starts no
   * Round's timer and never counts as a failed track.
   */
  async playTheme(trackId: string): Promise<void> {
    const deviceId = await this.device();
    await this.startTrack(deviceId, trackId, 0);
    this.repeating = true;
    await this.send(
      `${API}/me/player/repeat?state=track&device_id=${encodeURIComponent(deviceId)}`,
    );
  }

  private async startTrack(deviceId: string, trackId: string, offsetMs: number): Promise<void> {
    await this.send(`${API}/me/player/play?device_id=${encodeURIComponent(deviceId)}`, {
      uris: [`spotify:track:${trackId}`],
      position_ms: offsetMs,
    });
  }

  /**
   * Works again once the Host has a valid sign-in, refreshed if it was about to run out; rejects
   * with `NotSignedInError` while they have none.
   */
  async reconnect(): Promise<void> {
    await this.auth.accessToken();
  }

  /** Pauses the Host Console's device. With no device reported, nothing plays there to pause. */
  async pause(): Promise<void> {
    if (this.deviceId === null) return;
    await this.send(`${API}/me/player/pause?device_id=${encodeURIComponent(this.deviceId)}`);
  }

  /** The Host Console's device, waiting up to `DEVICE_WAIT_MS` for it to report one. */
  private device(): Promise<string> {
    if (this.deviceId !== null) return Promise.resolve(this.deviceId);
    return new Promise((resolve, reject) => {
      const resume = (deviceId: string) => {
        clearTimeout(timeout);
        resolve(deviceId);
      };
      const timeout = setTimeout(() => {
        this.waitingForDevice.delete(resume);
        reject(new MusicSourceError(NO_DEVICE));
      }, DEVICE_WAIT_MS);
      this.waitingForDevice.add(resume);
    });
  }

  /** Follows `next` from `url` and returns the items of every page. */
  private async everyPage<Item>(url: string): Promise<Item[]> {
    const items: Item[] = [];
    for (let next: string | null = url; next;) {
      const page: Page<Item> = await this.get(next);
      items.push(...page.items);
      next = page.next;
    }
    return items;
  }

  /** GETs a Web API URL with the Host's access token. */
  private async get<Body>(url: string): Promise<Body> {
    return (await this.request('GET', url)) as Body;
  }

  /** PUTs a playback command to a Web API URL with the Host's access token, and a JSON body if given. */
  private async send(url: string, body?: object): Promise<void> {
    await this.request('PUT', url, body);
  }

  /**
   * Calls the Web API with the Host's access token and returns the parsed body, `null` when there is
   * none (a playback command's `204`). Spotify's error statuses throw.
   */
  private async request(method: 'GET' | 'PUT', url: string, body?: object): Promise<unknown> {
    const response = await this.fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${await this.auth.accessToken()}`,
        ...(body && { 'content-type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const parsed: unknown = await response.json().catch(() => null);
    if (response.ok) return parsed;
    throw apiError(url, response.status, parsed);
  }
}

/** The error a Web API call Spotify refused becomes: the Host's own message for a missing Premium. */
function apiError(url: string, status: number, body: unknown): Error {
  const reason = errorReason(body);
  if (status === 403 && reason === 'PREMIUM_REQUIRED')
    return new MusicSourceError(PREMIUM_REQUIRED);
  return new SpotifyApiError(url, status, reason);
}

/** A Spotify id: 22 base-62 characters. */
const ID = '[0-9A-Za-z]{22}';
const PLAYLIST_REFERENCES = [
  new RegExp(`^(${ID})$`),
  new RegExp(`^spotify:playlist:(${ID})$`),
  // A share link, localised (`/intl-fr/`) or not, often with a `?si=` tracking parameter.
  new RegExp(`^https://open\\.spotify\\.com/(?:intl-[\\w-]+/)?playlist/(${ID})(?:[?#].*)?$`),
];

/** The Playlist id in a listed id, a Spotify URI or a share link. */
function playlistIdFrom(reference: string): string {
  const trimmed = reference.trim();
  for (const pattern of PLAYLIST_REFERENCES) {
    const id = pattern.exec(trimmed)?.[1];
    if (id) return id;
  }
  throw new MusicSourceError(NOT_A_PLAYLIST_LINK);
}

function toPlaylistItem({ is_local, item }: SpotifyPlaylistItem): PlaylistItem {
  if (is_local) return { kind: 'localFile' };
  if (!item) return { kind: 'unavailable' };
  if (item.type === 'episode') return { kind: 'episode' };
  const { id, name, artists, duration_ms, is_playable, album } = item;
  return {
    kind: 'track',
    // Spotify leaves `is_playable` out when it can't tell: only an explicit `false` skips the track.
    playable: is_playable !== false,
    track: {
      id,
      title: name,
      artists: artists.map((artist) => artist.name),
      durationMs: duration_ms,
      // Spotify lists the images widest first.
      coverUrl: album.images[0]?.url ?? null,
    },
  };
}

/** A Web API call Spotify answered with an error status. */
class SpotifyApiError extends Error {
  constructor(
    url: string,
    readonly status: number,
    reason: string | null,
  ) {
    super(`Spotify answered ${status}${reason ? ` ${reason}` : ''} to ${url}`);
  }
}

/** The `reason` of a Web API error body, such as `PREMIUM_REQUIRED`. */
function errorReason(body: unknown): string | null {
  const error = isRecord(body) ? body['error'] : null;
  return isRecord(error) && typeof error['reason'] === 'string' ? error['reason'] : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The parts of the Web API's responses Blindspot reads. */
interface Page<Item> {
  items: Item[];
  next: string | null;
}

/** What `/playlists/{id}?fields=id,name,owner(id)` returns, and the part of each `/me/playlists` entry Blindspot reads. */
interface PlaylistDetails {
  id: string;
  name: string;
  owner: { id: string };
}

interface SimplifiedPlaylist extends PlaylistDetails {
  /** `null` for a Playlist whose items the app can't read. */
  items: { total: number } | null;
}

/** One entry of `/playlists/{id}/items`. `item` is `null` once Spotify has removed it. */
interface SpotifyPlaylistItem {
  is_local: boolean;
  item:
    | {
        type: 'track';
        id: string;
        name: string;
        artists: { name: string }[];
        duration_ms: number;
        is_playable?: boolean;
        album: { images: { url: string }[] };
      }
    | { type: 'episode' }
    | null;
}
