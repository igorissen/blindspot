import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeSpotifyFetch, SPOTIFY_TOKEN_URL } from '../../support/fake-spotify-fetch.js';
import { startTestServer, TEST_SPOTIFY, type TestServer } from '../../support/test-server.js';

const SCOPES = [
  'streaming',
  'user-read-playback-state',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-read-email',
  'user-read-private',
];

/** What the Web Playback SDK checks the token for before it registers a device. */
const WEB_PLAYBACK_SCOPES = ['streaming', 'user-read-email', 'user-read-private'];

describe('signing in to Spotify from the Host Console', () => {
  let spotify: FakeSpotifyFetch;
  let server: TestServer;

  beforeEach(async () => {
    spotify = new FakeSpotifyFetch();
    server = await startTestServer({ spotify });
  });

  afterEach(async () => {
    await server.close();
  });

  const get = (path: string) => fetch(`${server.baseUrl}${path}`, { redirect: 'manual' });

  /** Follows /login to Spotify's consent page and returns the authorize URL it sent the Host to. */
  async function login(): Promise<URL> {
    const response = await get('/login');
    expect(response.status).toBe(302);
    return new URL(response.headers.get('location') ?? '');
  }

  async function hostSignIn() {
    const { snapshots } = await server.connect('host');
    return snapshots.at(-1)?.signIn;
  }

  it('shows the Host Console signed out until the Host signs in', async () => {
    expect(await hostSignIn()).toEqual({ status: 'signedOut', error: null });
  });

  it('sends the Host to Spotify with PKCE, the listed scopes and no client secret', async () => {
    const authorize = await login();

    expect(authorize.origin + authorize.pathname).toBe('https://accounts.spotify.com/authorize');
    const params = authorize.searchParams;
    expect(params.get('client_id')).toBe(TEST_SPOTIFY.clientId);
    expect(params.get('response_type')).toBe('code');
    expect(params.get('redirect_uri')).toBe(TEST_SPOTIFY.redirectUri);
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    expect(params.get('state')).toMatch(/^[\w-]{16,}$/);
    expect(params.get('scope')?.split(' ')).toEqual(SCOPES);
    expect(params.has('client_secret')).toBe(false);
  });

  it('asks for every scope the Web Playback SDK needs, so the Host Console can play', async () => {
    const authorize = await login();

    expect(authorize.searchParams.get('scope')?.split(' ')).toEqual(
      expect.arrayContaining(WEB_PLAYBACK_SCOPES),
    );
  });

  it('trades the code for tokens with the PKCE verifier, then shows the Host signed in', async () => {
    const authorize = await login();
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-authorization-code');

    const callback = await get(
      `/callback?code=the-code&state=${authorize.searchParams.get('state')}`,
    );

    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe('/host');
    const [request] = spotify.requests;
    expect(request.method).toBe('POST');
    expect(request.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(request.headers.has('authorization')).toBe(false);
    expect(Object.fromEntries(request.form)).toEqual({
      grant_type: 'authorization_code',
      code: 'the-code',
      redirect_uri: TEST_SPOTIFY.redirectUri,
      client_id: TEST_SPOTIFY.clientId,
      code_verifier: expect.stringMatching(/^[\w-]{43,128}$/),
    });
    const challenge = createHash('sha256')
      .update(request.form.get('code_verifier') ?? '')
      .digest('base64url');
    expect(challenge).toBe(authorize.searchParams.get('code_challenge'));
    expect(await hostSignIn()).toEqual({ status: 'signedIn' });
  });

  it('tells the Host when they did not allow access on Spotify', async () => {
    const authorize = await login();

    const callback = await get(
      `/callback?error=access_denied&state=${authorize.searchParams.get('state')}`,
    );

    expect(callback.headers.get('location')).toBe('/host');
    expect(spotify.requests).toEqual([]);
    expect(await hostSignIn()).toEqual({
      status: 'signedOut',
      error: 'Blindspot can’t play without access to your Spotify account. Sign in and allow it.',
    });
  });

  it('refuses a callback that no sign-in on this server started', async () => {
    await login();

    const callback = await get('/callback?code=the-code&state=forged');

    expect(callback.headers.get('location')).toBe('/host');
    expect(spotify.requests).toEqual([]);
    expect(await hostSignIn()).toEqual({
      status: 'signedOut',
      error: 'This sign-in has expired. Sign in again.',
    });
  });

  it('accepts each sign-in’s callback only once', async () => {
    const authorize = await login();
    const state = authorize.searchParams.get('state');
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-invalid-grant', 400);
    await get(`/callback?code=the-code&state=${state}`);

    await get(`/callback?code=the-code&state=${state}`);

    expect(spotify.requests).toHaveLength(1);
  });

  it('tells the Host and logs it when Spotify refuses the code', async () => {
    const authorize = await login();
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-invalid-grant', 400);

    const callback = await get(`/callback?code=spent&state=${authorize.searchParams.get('state')}`);

    expect(callback.headers.get('location')).toBe('/host');
    expect(await hostSignIn()).toEqual({
      status: 'signedOut',
      error: 'Spotify refused the sign-in. Sign in again.',
    });
    expect(server.logger.errors.join('\n')).toContain('invalid_grant');
  });

  it('tells the Host when Spotify can’t be reached during the sign-in', async () => {
    const authorize = await login();
    spotify.failNetwork(SPOTIFY_TOKEN_URL);

    await get(`/callback?code=the-code&state=${authorize.searchParams.get('state')}`);

    expect(await hostSignIn()).toEqual({
      status: 'signedOut',
      error: 'Blindspot couldn’t reach Spotify. Check the connection and sign in again.',
    });
  });
});
