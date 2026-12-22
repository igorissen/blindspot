import { COMMAND_EVENT, type Command, type CommandAck, type HostSnapshot } from '@blindspot/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FakeSpotifyFetch,
  FRIDAY_NIGHT_CLASSICS,
  SPOTIFY_TOKEN_URL,
  WEB_API,
} from '../../support/fake-spotify-fetch.js';
import { startTestServer, type TestDisplay, type TestServer } from '../../support/test-server.js';

const FRIDAY = FRIDAY_NIGHT_CLASSICS;

describe('picking a Spotify Playlist on the Host Console', () => {
  let spotify: FakeSpotifyFetch;
  let server: TestServer;
  let host: TestDisplay<'host'>;

  beforeEach(async () => {
    spotify = new FakeSpotifyFetch();
    server = await startTestServer({ spotify });
    const login = await fetch(`${server.baseUrl}/login`, { redirect: 'manual' });
    const state = new URL(login.headers.get('location') ?? '').searchParams.get('state');
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-authorization-code');
    await fetch(`${server.baseUrl}/callback?code=the-code&state=${state}`, { redirect: 'manual' });
    host = await server.connect('host');
  });

  afterEach(async () => {
    await server.close();
  });

  const send = (command: Command): Promise<CommandAck> =>
    host.socket.emitWithAck(COMMAND_EVENT, command);

  it('lists the Host’s Playlists, with the one Spotify owns greyed out', async () => {
    spotify

      .respond(WEB_API.myPlaylists, 'me-playlists')

      .respond(WEB_API.myPlaylistsPage2, 'me-playlists-page-2');

    await send({ type: 'listPlaylists' });

    const { playlists } = await host.snapshotWhere((s) => s.playlists?.status === 'listed');
    expect(playlists).toMatchObject({
      status: 'listed',
      playlists: [
        { name: 'Friday Night Classics', unavailableReason: null },
        { name: '2000s Party', unavailableReason: null },
        { name: 'Today’s Top Hits', unavailableReason: expect.stringContaining('copy the tracks') },
      ],
    });
  });

  it('loads a pasted Playlist link and shows how many tracks loaded and how many were skipped', async () => {
    spotify

      .respond(WEB_API.playlist(FRIDAY), 'playlist')

      .respond(WEB_API.items(FRIDAY), 'playlist-items')

      .respond(WEB_API.itemsPage2(FRIDAY), 'playlist-items-page-2');

    const ack = await send({
      type: 'pickPlaylistLink',
      link: `https://open.spotify.com/playlist/${FRIDAY}?si=4f1c8a2b9d3e4f5a`,
    });

    expect(ack).toEqual({ ok: true });
    const loaded = await host.snapshotWhere((s) => s.playlist?.status === 'loaded');
    expect(loaded.playlist).toEqual({
      status: 'loaded',
      id: FRIDAY,
      name: 'Friday Night Classics',
      loadedCount: 2,
      skippedCount: 4,
    } satisfies HostSnapshot['playlist']);
  });

  it('tells the Host when what they pasted isn’t a Playlist link', async () => {
    await send({
      type: 'pickPlaylistLink',
      link: 'https://open.spotify.com/album/1A2GTWGtFfWp7KSQTwWOyo',
    });

    const failed = await host.snapshotWhere((s) => s.playlist?.status === 'failed');
    expect(failed.playlist).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('That isn’t a Spotify Playlist link.'),
    });
    expect(server.logger.errors).toEqual([]);
  });
});
