import { COMMAND_EVENT, type Command, type CommandAck, type HostSnapshot } from '@blindspot/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeSpotifyFetch, SPOTIFY_TOKEN_URL } from '../../support/fake-spotify-fetch.js';
import { startTestServer, type TestDisplay, type TestServer } from '../../support/test-server.js';

const FRIDAY = '3cEYpjA9oz9GiPac4AsH4n';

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
      .respond('https://api.spotify.com/v1/me/playlists?limit=50', 'me-playlists')
      .respond('https://api.spotify.com/v1/me/playlists?offset=50&limit=50', 'me-playlists-page-2');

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
      .respond(
        `https://api.spotify.com/v1/playlists/${FRIDAY}?fields=id,name,owner(id)`,
        'playlist',
      )
      .respond(
        `https://api.spotify.com/v1/playlists/${FRIDAY}/items?market=from_token&additional_types=episode&limit=50`,
        'playlist-items',
      )
      .respond(
        `https://api.spotify.com/v1/playlists/${FRIDAY}/items?offset=50&limit=50&market=from_token&additional_types=episode`,
        'playlist-items-page-2',
      );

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
