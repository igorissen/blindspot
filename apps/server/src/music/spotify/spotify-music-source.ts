import type { PlaylistSummary, SignIn } from '@blindspot/shared';
import {
  type LoadedPlaylist,
  type MusicSource,
  MusicSourceError,
  type PlaylistItem,
} from '../music-source.js';
import type { SpotifyAuth } from './spotify-auth.js';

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

/** Spotify behind the `MusicSource` seam (ADR 0001): the Host's Playlists through the Web API. */
export class SpotifyMusicSource implements MusicSource {
  constructor(
    private readonly auth: SpotifyAuth,
    private readonly fetch: typeof globalThis.fetch,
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

  async play(): Promise<void> {
    throw new Error('Playing through Spotify is not built yet.');
  }

  async pause(): Promise<void> {
    throw new Error('Pausing Spotify is not built yet.');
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
    const response = await this.fetch(url, {
      headers: { authorization: `Bearer ${await this.auth.accessToken()}` },
    });
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return body as Body;
    const reason = errorReason(body);
    if (response.status === 403 && reason === 'PREMIUM_REQUIRED') {
      throw new MusicSourceError(PREMIUM_REQUIRED);
    }
    throw new SpotifyApiError(url, response.status, reason);
  }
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
