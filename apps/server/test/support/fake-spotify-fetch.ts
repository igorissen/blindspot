import { readFileSync } from 'node:fs';

/** A request the fake received, with its form body decoded. */
export interface RecordedRequest {
  url: string;
  method: string;
  headers: Headers;
  /** The raw request body, empty when there is none. */
  body: string;
  form: URLSearchParams;
}

/** The recorded Spotify responses in `test/music/spotify/fixtures`. */
export type SpotifyFixture =
  | 'token-authorization-code'
  | 'token-refresh'
  | 'token-refresh-without-rotation'
  | 'token-invalid-grant'
  | 'me-playlists'
  | 'me-playlists-page-2'
  | 'playlist'
  | 'playlist-spotify-owned'
  | 'playlist-items'
  | 'playlist-items-page-2'
  | 'error-premium-required'
  | 'error-not-found'
  | 'error-device-not-found';

/**
 * Stands in for `fetch` in front of Spotify: it answers each request with the
 * next recorded response queued for its URL, and keeps every request it got.
 * A request with nothing queued fails, so a test never reaches real Spotify.
 */
export class FakeSpotifyFetch {
  readonly requests: RecordedRequest[] = [];
  private readonly queued = new Map<string, (() => Response | Promise<Response>)[]>();

  /** Queues a recorded fixture as the answer to the next request to `url`. */
  respond(url: string, fixture: SpotifyFixture, status = 200): this {
    const body = readFileSync(
      new URL(`../music/spotify/fixtures/${fixture}.json`, import.meta.url),
    );
    return this.queue(url, () => new Response(body, { status, headers: JSON_HEADERS }));
  }

  /** Answers the next request to `url` with no body, as Spotify answers a playback command it carried out. */
  respondEmpty(url: string, status = 204): this {
    return this.queue(url, () => new Response(null, { status }));
  }

  /** Makes the next request to `url` fail as a network error would. */
  failNetwork(url: string): this {
    return this.queue(url, () => {
      throw new TypeError('fetch failed');
    });
  }

  /** Leaves the next request to `url` unanswered, as a Spotify that hangs would. */
  hang(url: string): this {
    return this.queue(url, () => new Promise<Response>(() => {}));
  }

  /** Holds the next request to `url` until the returned function answers it with no body. */
  holdEmpty(url: string): () => void {
    let answer!: (response: Response) => void;
    const held = new Promise<Response>((resolve) => (answer = resolve));
    this.queue(url, () => held);
    return () => answer(new Response(null, { status: 204 }));
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const body = typeof init?.body === 'string' ? init.body : String(init?.body ?? '');
    this.requests.push({
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body,
      form: new URLSearchParams(body),
    });
    const next = this.queued.get(url)?.shift();
    if (!next) throw new Error(`FakeSpotifyFetch has no response queued for ${url}`);
    return next();
  };

  private queue(url: string, answer: () => Response | Promise<Response>): this {
    this.queued.set(url, [...(this.queued.get(url) ?? []), answer]);
    return this;
  }
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

export const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';

/** The Web API URLs the Spotify music source calls, for the Playlists in the fixtures. */
export const WEB_API = {
  myPlaylists: 'https://api.spotify.com/v1/me/playlists?limit=50',
  myPlaylistsPage2: 'https://api.spotify.com/v1/me/playlists?offset=50&limit=50',
  playlist: (id: string) => `https://api.spotify.com/v1/playlists/${id}?fields=id,name,owner(id)`,
  items: (id: string) =>
    `https://api.spotify.com/v1/playlists/${id}/items?market=from_token&additional_types=episode&limit=50`,
  play: (deviceId: string) => `https://api.spotify.com/v1/me/player/play?device_id=${deviceId}`,
  pause: (deviceId: string) => `https://api.spotify.com/v1/me/player/pause?device_id=${deviceId}`,
  repeat: (state: 'track' | 'off', deviceId: string) =>
    `https://api.spotify.com/v1/me/player/repeat?state=${state}&device_id=${deviceId}`,
  itemsPage2: (id: string) =>
    `https://api.spotify.com/v1/playlists/${id}/items?offset=50&limit=50&market=from_token&additional_types=episode`,
};

/** The id the Web Playback SDK gave the Host Console's "Blindspot" device, in the playback tests. */
export const DEVICE = 'bf1c0dd8e4a5d1f3c2b7a9e6d5c4b3a2f1e0d9c8';

/** The ids of the Playlists in the fixtures: one of the Host's own, and one Spotify owns. */
export const FRIDAY_NIGHT_CLASSICS = '3cEYpjA9oz9GiPac4AsH4n';
export const TODAYS_TOP_HITS = '37i9dQZF1DXcBWIGoYBM5M';
