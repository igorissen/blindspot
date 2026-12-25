import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MusicStoppedError } from '../../../src/music/music-source.js';
import { NotSignedInError, SpotifyAuth } from '../../../src/music/spotify/spotify-auth.js';
import { FakeSpotifyFetch, SPOTIFY_TOKEN_URL } from '../../support/fake-spotify-fetch.js';
import { TEST_SPOTIFY } from '../../support/test-server.js';

const SILENT = { error: () => {} };
const HOUR = 3_600_000;
const MINUTE = 60_000;

describe('the Spotify access token', () => {
  let spotify: FakeSpotifyFetch;
  let now: number;
  let auth: SpotifyAuth;

  beforeEach(() => {
    spotify = new FakeSpotifyFetch();
    now = 1_700_000_000_000;
    auth = new SpotifyAuth(TEST_SPOTIFY, spotify.fetch, () => now, SILENT);
  });

  async function signIn(): Promise<void> {
    const state = new URL(auth.beginSignIn()).searchParams.get('state') ?? '';
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-authorization-code');
    await auth.completeSignIn({ code: 'the-code', state });
  }

  const refreshRequests = () =>
    spotify.requests.filter(({ form }) => form.get('grant_type') === 'refresh_token');

  it('is refused before the Host signs in', async () => {
    await expect(auth.accessToken()).rejects.toThrow(NotSignedInError);
  });

  it('is the one from the sign-in while it has more than a minute left', async () => {
    await signIn();
    now += HOUR - MINUTE - 1;

    expect(await auth.accessToken()).toBe('BQAccessTokenFromTheAuthorizationCode');
    expect(refreshRequests()).toEqual([]);
  });

  it('is refreshed with the refresh token and the Client ID only, a minute before it expires', async () => {
    await signIn();
    now += HOUR - MINUTE;
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-refresh');

    expect(await auth.accessToken()).toBe('BQAccessTokenFromTheRefresh');
    const [request] = refreshRequests();
    expect(request.headers.has('authorization')).toBe(false);
    expect(Object.fromEntries(request.form)).toEqual({
      grant_type: 'refresh_token',
      refresh_token: 'AQRefreshTokenFromTheAuthorizationCode',
      client_id: TEST_SPOTIFY.clientId,
    });
  });

  it('refreshes next with the refresh token Spotify rotated in', async () => {
    await signIn();
    now += HOUR;
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-refresh');
    await auth.accessToken();
    now += HOUR;
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-refresh-without-rotation');

    expect(await auth.accessToken()).toBe('BQAccessTokenFromTheRefreshWithoutRotation');
    expect(refreshRequests()[1].form.get('refresh_token')).toBe('AQRotatedRefreshToken');
  });

  it('keeps the refresh token Spotify did not rotate', async () => {
    await signIn();
    now += HOUR;
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-refresh-without-rotation');
    await auth.accessToken();
    now += HOUR;
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-refresh');

    await auth.accessToken();
    expect(refreshRequests()[1].form.get('refresh_token')).toBe(
      'AQRefreshTokenFromTheAuthorizationCode',
    );
  });

  it('is refreshed once for calls that need it at the same time', async () => {
    await signIn();
    now += HOUR;
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-refresh');

    const tokens = await Promise.all([auth.accessToken(), auth.accessToken()]);

    expect(tokens).toEqual(['BQAccessTokenFromTheRefresh', 'BQAccessTokenFromTheRefresh']);
    expect(refreshRequests()).toHaveLength(1);
  });

  it('signs the Host out when Spotify refuses the refresh', async () => {
    await signIn();
    now += HOUR;
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-invalid-grant', 400);

    const refused = auth.accessToken();
    await expect(refused).rejects.toThrow(NotSignedInError);
    await expect(refused).rejects.toThrow('Your Spotify sign-in ran out. Sign in again.');
    expect(auth.signIn()).toEqual({
      status: 'signedOut',
      error: 'Your Spotify sign-in ran out. Sign in again.',
    });
  });

  it('keeps the Host signed in when Spotify can’t be reached, and tries again next time', async () => {
    await signIn();
    now += HOUR;
    spotify.failNetwork(SPOTIFY_TOKEN_URL).respond(SPOTIFY_TOKEN_URL, 'token-refresh');

    const unreachable = auth.accessToken();
    await expect(unreachable).rejects.toThrow(MusicStoppedError);
    await expect(unreachable).rejects.toThrow(
      'Blindspot couldn’t reach Spotify. Check the connection, then reconnect.',
    );
    expect(auth.signIn()).toEqual({ status: 'signedIn' });
    expect(await auth.accessToken()).toBe('BQAccessTokenFromTheRefresh');
  });

  describe('a refresh Spotify leaves unanswered', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('gives up well before the server’s playback timeout, keeping the Host signed in', async () => {
      await signIn();
      vi.useFakeTimers();
      now += HOUR;
      spotify.hang(SPOTIFY_TOKEN_URL).respond(SPOTIFY_TOKEN_URL, 'token-refresh');

      const hanging = auth.accessToken();
      const failed = expect(hanging).rejects.toThrow(MusicStoppedError);
      await vi.advanceTimersByTimeAsync(1_500);

      await failed;
      expect(auth.signIn()).toEqual({ status: 'signedIn' });
      expect(await auth.accessToken()).toBe('BQAccessTokenFromTheRefresh');
    });
  });
});
