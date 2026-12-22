import { beforeEach, describe, expect, it } from 'vitest';
import { MusicSourceError } from '../../../src/music/music-source.js';
import { SpotifyAuth } from '../../../src/music/spotify/spotify-auth.js';
import { SpotifyMusicSource } from '../../../src/music/spotify/spotify-music-source.js';
import { FakeSpotifyFetch, SPOTIFY_TOKEN_URL } from '../../support/fake-spotify-fetch.js';
import { TEST_SPOTIFY } from '../../support/test-server.js';

const MY_PLAYLISTS = 'https://api.spotify.com/v1/me/playlists?limit=50';
const MY_PLAYLISTS_PAGE_2 = 'https://api.spotify.com/v1/me/playlists?offset=50&limit=50';
const FRIDAY = '3cEYpjA9oz9GiPac4AsH4n';
const FRIDAY_PLAYLIST = `https://api.spotify.com/v1/playlists/${FRIDAY}?fields=id,name,owner(id)`;
const FRIDAY_ITEMS = `https://api.spotify.com/v1/playlists/${FRIDAY}/items?market=from_token&additional_types=episode&limit=50`;
const FRIDAY_ITEMS_PAGE_2 = `https://api.spotify.com/v1/playlists/${FRIDAY}/items?offset=50&limit=50&market=from_token&additional_types=episode`;
const TOP_HITS = '37i9dQZF1DXcBWIGoYBM5M';

describe('the Spotify music source', () => {
  let spotify: FakeSpotifyFetch;
  let music: SpotifyMusicSource;

  beforeEach(async () => {
    spotify = new FakeSpotifyFetch();
    const auth = new SpotifyAuth(TEST_SPOTIFY, spotify.fetch, () => 0, { error: () => {} });
    const state = new URL(auth.beginSignIn()).searchParams.get('state') ?? '';
    spotify.respond(SPOTIFY_TOKEN_URL, 'token-authorization-code');
    await auth.completeSignIn({ code: 'the-code', state });
    music = new SpotifyMusicSource(auth, spotify.fetch);
  });

  describe('listing Playlists', () => {
    it('lists every page of the Host’s own and followed Playlists, greying out those Spotify owns', async () => {
      spotify
        .respond(MY_PLAYLISTS, 'me-playlists')
        .respond(MY_PLAYLISTS_PAGE_2, 'me-playlists-page-2');

      expect(await music.listPlaylists()).toEqual([
        {
          id: '3cEYpjA9oz9GiPac4AsH4n',
          name: 'Friday Night Classics',
          itemCount: 78,
          unavailableReason: null,
        },
        {
          id: '6UeSakyzhiEt4NB3UAd6NQ',
          name: '2000s Party',
          itemCount: 120,
          unavailableReason: null,
        },
        {
          id: '37i9dQZF1DXcBWIGoYBM5M',
          name: 'Today’s Top Hits',
          itemCount: null,
          unavailableReason:
            'Spotify doesn’t let apps read its own Playlists: copy the tracks into one of yours.',
        },
      ]);
    });

    it('calls the Web API with the Host’s access token', async () => {
      spotify
        .respond(MY_PLAYLISTS, 'me-playlists')
        .respond(MY_PLAYLISTS_PAGE_2, 'me-playlists-page-2');

      await music.listPlaylists();

      const apiCalls = spotify.requests.filter(({ url }) =>
        url.startsWith('https://api.spotify.com'),
      );
      expect(apiCalls.map(({ headers }) => headers.get('authorization'))).toEqual([
        'Bearer BQAccessTokenFromTheAuthorizationCode',
        'Bearer BQAccessTokenFromTheAuthorizationCode',
      ]);
    });

    it('tells the Host Blindspot needs Spotify Premium when Spotify answers 403 PREMIUM_REQUIRED', async () => {
      spotify.respond(MY_PLAYLISTS, 'error-premium-required', 403);

      const listing = music.listPlaylists();

      await expect(listing).rejects.toThrow(MusicSourceError);
      await expect(listing).rejects.toThrow('Blindspot needs Spotify Premium.');
    });
  });

  describe('loading a Playlist', () => {
    const respondWithFriday = () =>
      spotify
        .respond(FRIDAY_PLAYLIST, 'playlist')
        .respond(FRIDAY_ITEMS, 'playlist-items')
        .respond(FRIDAY_ITEMS_PAGE_2, 'playlist-items-page-2');

    it('reads every page of items for the Host’s market, marking what a Round can’t play', async () => {
      respondWithFriday();

      expect(await music.loadPlaylist(FRIDAY)).toEqual({
        id: FRIDAY,
        name: 'Friday Night Classics',
        items: [
          {
            kind: 'track',
            playable: true,
            track: {
              id: '4uLU6hMCjMI75M1A2tKUQC',
              title: 'Midnight Arcade (Remastered)',
              artists: ['The Pixel Hearts', 'Luna Vega'],
              durationMs: 214813,
              coverUrl: 'https://i.scdn.co/image/ab67616d0000b273cover640',
            },
          },
          {
            kind: 'track',
            playable: false,
            track: {
              id: '7ouMYWpwJ422jRcDASZB7P',
              title: 'Gone Grey',
              artists: ['Vanished'],
              durationMs: 187000,
              coverUrl: null,
            },
          },
          { kind: 'episode' },
          { kind: 'localFile' },
          { kind: 'unavailable' },
          {
            kind: 'track',
            playable: true,
            track: {
              id: '3n3Ppam7vgaVa1iaRUc9Lp',
              title: 'Satellite Heart',
              artists: ['Orbit & The Moons'],
              durationMs: 245360,
              coverUrl: 'https://i.scdn.co/image/ab67616d0000b273satellite',
            },
          },
        ],
      });
    });

    it.each([
      ['a share link', `https://open.spotify.com/playlist/${FRIDAY}?si=4f1c8a2b9d3e4f5a`],
      ['a localised link', `https://open.spotify.com/intl-fr/playlist/${FRIDAY}`],
      ['a Spotify URI', `spotify:playlist:${FRIDAY}`],
      ['a link with spaces around it', `  https://open.spotify.com/playlist/${FRIDAY}\n`],
    ])('loads the Playlist from %s the Host pasted', async (_, link) => {
      respondWithFriday();

      const loaded = await music.loadPlaylist(link);

      expect(loaded.id).toBe(FRIDAY);
      expect(loaded.items).toHaveLength(6);
    });

    it('refuses a Playlist Spotify owns before asking for its items, which Spotify won’t give', async () => {
      spotify.respond(
        `https://api.spotify.com/v1/playlists/${TOP_HITS}?fields=id,name,owner(id)`,
        'playlist-spotify-owned',
      );

      const loading = music.loadPlaylist(`https://open.spotify.com/playlist/${TOP_HITS}`);

      await expect(loading).rejects.toThrow(MusicSourceError);
      await expect(loading).rejects.toThrow(
        'Spotify doesn’t let apps read its own Playlists: copy the tracks into one of yours.',
      );
      expect(spotify.requests.filter(({ url }) => url.includes('/items'))).toEqual([]);
    });

    it('tells the Host when Spotify can’t find the Playlist', async () => {
      spotify.respond(FRIDAY_PLAYLIST, 'error-not-found', 404);

      const loading = music.loadPlaylist(FRIDAY);

      await expect(loading).rejects.toThrow(MusicSourceError);
      await expect(loading).rejects.toThrow(
        'Spotify can’t find this Playlist. Check the link, and that the Playlist is public or yours.',
      );
    });

    it('tells the Host Blindspot needs Spotify Premium when the items answer 403 PREMIUM_REQUIRED', async () => {
      spotify
        .respond(FRIDAY_PLAYLIST, 'playlist')
        .respond(FRIDAY_ITEMS, 'error-premium-required', 403);

      await expect(music.loadPlaylist(FRIDAY)).rejects.toThrow('Blindspot needs Spotify Premium.');
    });

    it.each([
      ['an album link', 'https://open.spotify.com/album/1A2GTWGtFfWp7KSQTwWOyo'],
      ['another site', `https://example.com/playlist/${FRIDAY}`],
      ['some text', 'my party playlist'],
    ])('refuses %s without calling Spotify', async (_, link) => {
      const loading = music.loadPlaylist(link);

      await expect(loading).rejects.toThrow(MusicSourceError);
      await expect(loading).rejects.toThrow('That isn’t a Spotify Playlist link.');
      expect(
        spotify.requests.filter(({ url }) => url.startsWith('https://api.spotify.com')),
      ).toEqual([]);
    });
  });
});
