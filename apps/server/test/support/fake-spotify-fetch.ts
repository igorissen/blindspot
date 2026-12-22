import { readFileSync } from 'node:fs';

/** A request the fake received, with its form body decoded. */
export interface RecordedRequest {
  url: string;
  method: string;
  headers: Headers;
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
  | 'error-not-found';

/**
 * Stands in for `fetch` in front of Spotify: it answers each request with the
 * next recorded response queued for its URL, and keeps every request it got.
 * A request with nothing queued fails, so a test never reaches real Spotify.
 */
export class FakeSpotifyFetch {
  readonly requests: RecordedRequest[] = [];
  private readonly queued = new Map<string, (() => Response)[]>();

  /** Queues a recorded fixture as the answer to the next request to `url`. */
  respond(url: string, fixture: SpotifyFixture, status = 200): this {
    const body = readFileSync(
      new URL(`../music/spotify/fixtures/${fixture}.json`, import.meta.url),
    );
    return this.queue(url, () => new Response(body, { status, headers: JSON_HEADERS }));
  }

  /** Makes the next request to `url` fail as a network error would. */
  failNetwork(url: string): this {
    return this.queue(url, () => {
      throw new TypeError('fetch failed');
    });
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    this.requests.push({
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      form: new URLSearchParams(
        typeof init?.body === 'string' ? init.body : String(init?.body ?? ''),
      ),
    });
    const next = this.queued.get(url)?.shift();
    if (!next) throw new Error(`FakeSpotifyFetch has no response queued for ${url}`);
    return next();
  };

  private queue(url: string, answer: () => Response): this {
    this.queued.set(url, [...(this.queued.get(url) ?? []), answer]);
    return this;
  }
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

export const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
