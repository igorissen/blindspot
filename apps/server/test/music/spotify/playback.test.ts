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
