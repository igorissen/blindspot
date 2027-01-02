import { COMMAND_EVENT, type Command, type CommandAck } from '@blindspot/shared';
import { request } from 'node:http';
import { networkInterfaces } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEVICE,
  FakeSpotifyFetch,
  FRIDAY_NIGHT_CLASSICS,
  SPOTIFY_TOKEN_URL,
  WEB_API,
} from '../../support/fake-spotify-fetch.js';
import { startTestServer, type TestDisplay, type TestServer } from '../../support/test-server.js';

const FRIDAY = FRIDAY_NIGHT_CLASSICS;

/** An address of this machine on its network, as a phone on the LAN would reach it. */
const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((address) => address?.family === 'IPv4' && !address.internal)?.address;

describe('Spotify playback in the Host Console', () => {
  let spotify: FakeSpotifyFetch;
  let server: TestServer;

  beforeEach(async () => {
    spotify = new FakeSpotifyFetch();
    server = await startTestServer({ spotify });
  });

  afterEach(async () => {
    await server.close();
  });

  async function signIn(): Promise<void> {
    const login = await fetch(`${server.baseUrl}/login`, { redirect: 'manual' });
    const state = new URL(login.headers.get('location') ?? '').searchParams.get('state');
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-authorization-code');
    await fetch(`${server.baseUrl}/callback?code=the-code&state=${state}`, { redirect: 'manual' });
  }

  /** The same path through the LAN address, as a phone would reach it. */
  const fromLan = (path: string) => `http://${lanAddress}:${new URL(server.baseUrl).port}${path}`;

  const reportDevice = (deviceId: unknown, base = server.baseUrl) =>
    fetch(`${base}/api/spotify/device`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    });

  describe('the access token the Web Playback SDK asks for', () => {
    it('hands the Host Console the Host’s access token once they signed in', async () => {
      await signIn();

      const response = await fetch(`${server.baseUrl}/api/spotify/token`);

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({
        accessToken: 'BQAccessTokenFromTheAuthorizationCode',
      });
    });

    it('refuses it before the Host signed in', async () => {
      const response = await fetch(`${server.baseUrl}/api/spotify/token`);

      expect(response.status).toBe(401);
    });

    it.skipIf(!lanAddress)(
      'never hands it to an address other than the laptop itself',
      async () => {
        await signIn();

        const response = await fetch(fromLan('/api/spotify/token'));

        expect(response.status).toBe(403);
        expect(await response.text()).not.toContain('BQAccessTokenFromTheAuthorizationCode');
      },
    );
  });

  /** GETs `path` over loopback with the `Host` header a browser would send for `host`. */
  const getAs = (host: string, path: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const { port } = new URL(server.baseUrl);
      request({ host: '127.0.0.1', port, path, headers: { host } }, (response) => {
        let body = '';
        response.on('data', (chunk: Buffer) => (body += chunk.toString()));
        response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
      })
        .on('error', reject)
        .end();
    });

  describe('a page that reaches the laptop under another name', () => {
    it('never hands the token to a page whose domain was rebound to 127.0.0.1', async () => {
      await signIn();

      const { status, body } = await getAs('rebound.example:8888', '/api/spotify/token');

      expect(status).toBe(403);
      expect(body).not.toContain('BQAccessTokenFromTheAuthorizationCode');
    });

    it.each(['127.0.0.1:8888', '[::1]:8888'])(
      'hands it to the Host Console at %s',
      async (host) => {
        await signIn();

        expect((await getAs(host, '/api/spotify/token')).status).toBe(200);
      },
    );
  });

  describe('a Theme the Host Console plays', () => {
    /** Cloud – Lukrembo, one of the Reveal Theme's tracks. */
    const THEME_TRACK = '5cZHn5iro8TInpLo0UyILQ';

    const playTheme = (trackId: unknown, base = server.baseUrl) =>
      fetch(`${base}/api/spotify/theme`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ trackId }),
      });

    beforeEach(async () => {
      await signIn();
      await reportDevice(DEVICE);
    });

    it('plays the Theme’s track on the Host Console’s device, on repeat', async () => {
      spotify.respondEmpty(WEB_API.play(DEVICE)).respondEmpty(WEB_API.repeat('track', DEVICE));

      expect((await playTheme(THEME_TRACK)).status).toBe(204);

      const play = spotify.requests.find(({ url }) => url === WEB_API.play(DEVICE));
      expect(JSON.parse(play?.body ?? '')).toEqual({
        uris: [`spotify:track:${THEME_TRACK}`],
        position_ms: 0,
      });
      expect(spotify.requests.map(({ url }) => url)).toContain(WEB_API.repeat('track', DEVICE));
    });

    it('plays no track that is no Theme’s', async () => {
      expect((await playTheme('4uLU6hMCjMI75M1A2tKUQC')).status).toBe(400);
      expect((await playTheme(42)).status).toBe(400);
      expect(spotify.requests.filter(({ url }) => url.includes('/me/player'))).toEqual([]);
    });

    it('answers with an error when Spotify can’t play it, for the Host Console to play its file', async () => {
      spotify.respond(WEB_API.play(DEVICE), 'error-device-not-found', 404);

      expect((await playTheme(THEME_TRACK)).status).toBe(502);
    });

    describe('given up on', () => {
      const stopTheme = (base = server.baseUrl) =>
        fetch(`${base}/api/spotify/theme`, { method: 'DELETE' });

      beforeEach(async () => {
        spotify.respondEmpty(WEB_API.play(DEVICE)).respondEmpty(WEB_API.repeat('track', DEVICE));
        await playTheme(THEME_TRACK);
      });

      it('is paused on the Host Console’s device', async () => {
        spotify.respondEmpty(WEB_API.pause(DEVICE));

        expect((await stopTheme()).status).toBe(204);

        expect(spotify.requests.at(-1)?.url).toBe(WEB_API.pause(DEVICE));
      });

      it('answers with an error when Spotify can’t pause it', async () => {
        spotify.failNetwork(WEB_API.pause(DEVICE));

        expect((await stopTheme()).status).toBe(502);
      });

      it.skipIf(!lanAddress)('is left alone by an address other than the laptop', async () => {
        expect((await stopTheme(fromLan(''))).status).toBe(403);
      });
    });

    it.skipIf(!lanAddress)('refuses a Theme from an address other than the laptop', async () => {
      expect((await playTheme(THEME_TRACK, fromLan(''))).status).toBe(403);
    });
  });

  describe('the device the Host Console reports', () => {
    let host: TestDisplay<'host'>;
    const send = (display: TestDisplay<'host' | 'play'>, command: Command): Promise<CommandAck> =>
      display.socket.emitWithAck(COMMAND_EVENT, command);

    beforeEach(async () => {
      await signIn();
      host = await server.connect('host');
    });

    /** Picks the Friday Playlist, opens the Session, has a Player join, and starts the first Round. */
    async function startFirstRound(): Promise<void> {
      spotify
        .respond(WEB_API.playlist(FRIDAY), 'playlist')
        .respond(WEB_API.items(FRIDAY), 'playlist-items')
        .respond(WEB_API.itemsPage2(FRIDAY), 'playlist-items-page-2');
      await send(host, { type: 'pickPlaylist', playlistId: FRIDAY });
      await host.snapshotWhere((s) => s.playlist?.status === 'loaded');
      expect(await send(host, { type: 'startSession' })).toEqual({ ok: true });
      const player = await server.connect('play');
      expect(await send(player, { type: 'joinSession', nickname: 'Ada' })).toEqual({ ok: true });
      expect(await send(host, { type: 'startRound' })).toEqual({ ok: true });
    }

    it('starts each Round on the device the Host Console reported', async () => {
      expect((await reportDevice(DEVICE)).status).toBe(204);
      spotify.respondEmpty(WEB_API.play(DEVICE));

      await startFirstRound();

      const play = await vi.waitFor(() => {
        const request = spotify.requests.find(({ url }) => url === WEB_API.play(DEVICE));
        if (!request) throw new Error('No play request yet');
        return request;
      });
      expect(play.method).toBe('PUT');
      expect(JSON.parse(play.body)).toEqual({
        uris: [expect.stringMatching(/^spotify:track:\w{22}$/)],
        position_ms: expect.any(Number),
      });
    });

    it('refuses a report without a device id', async () => {
      expect((await reportDevice('')).status).toBe(400);
      expect((await reportDevice(42)).status).toBe(400);
    });

    it.skipIf(!lanAddress)(
      'refuses a report from an address other than the laptop itself',
      async () => {
        expect((await reportDevice(DEVICE, fromLan(''))).status).toBe(403);
      },
    );
  });
});
