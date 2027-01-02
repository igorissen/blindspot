import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MusicSourceError, MusicStoppedError } from '../../../src/music/music-source.js';
import { SpotifyAuth } from '../../../src/music/spotify/spotify-auth.js';
import { SpotifyMusicSource } from '../../../src/music/spotify/spotify-music-source.js';
import {
  DEVICE,
  FakeSpotifyFetch,
  FRIDAY_NIGHT_CLASSICS,
  SPOTIFY_TOKEN_URL,
  TODAYS_TOP_HITS,
  WEB_API,
} from '../../support/fake-spotify-fetch.js';
import { TEST_SPOTIFY } from '../../support/test-server.js';

const MY_PLAYLISTS = WEB_API.myPlaylists;
const MY_PLAYLISTS_PAGE_2 = WEB_API.myPlaylistsPage2;
const FRIDAY = FRIDAY_NIGHT_CLASSICS;
const FRIDAY_PLAYLIST = WEB_API.playlist(FRIDAY);
const FRIDAY_ITEMS = WEB_API.items(FRIDAY);
const FRIDAY_ITEMS_PAGE_2 = WEB_API.itemsPage2(FRIDAY);
const TOP_HITS = TODAYS_TOP_HITS;
const PLAY = WEB_API.play(DEVICE);
const PAUSE = WEB_API.pause(DEVICE);
const REPEAT_TRACK = WEB_API.repeat('track', DEVICE);
const REPEAT_OFF = WEB_API.repeat('off', DEVICE);
/** Cloud – Lukrembo, one of the Reveal Theme's tracks. */
const THEME_TRACK = '5cZHn5iro8TInpLo0UyILQ';

describe('the Spotify music source', () => {
  let spotify: FakeSpotifyFetch;
  let music: SpotifyMusicSource;
  let auth: SpotifyAuth;

  beforeEach(async () => {
    spotify = new FakeSpotifyFetch();
    auth = new SpotifyAuth(TEST_SPOTIFY, spotify.fetch, () => 0, { error: () => {} });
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
      spotify.respond(WEB_API.playlist(TOP_HITS), 'playlist-spotify-owned');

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

  describe('playing on the Host Console', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('starts the track on the Host Console’s device at the Round’s start position', async () => {
      music.useDevice(DEVICE);
      spotify.respondEmpty(PLAY);

      await music.play('4uLU6hMCjMI75M1A2tKUQC', 42_000);

      const [request] = spotify.requests.filter(({ url }) => url === PLAY);
      expect(request?.method).toBe('PUT');
      expect(request?.headers.get('authorization')).toBe(
        'Bearer BQAccessTokenFromTheAuthorizationCode',
      );
      expect(request?.headers.get('content-type')).toBe('application/json');
      expect(JSON.parse(request?.body ?? '')).toEqual({
        uris: ['spotify:track:4uLU6hMCjMI75M1A2tKUQC'],
        position_ms: 42_000,
      });
    });

    it('plays on the device the Host Console reported last, as a reload gives it a new one', async () => {
      music.useDevice('an-earlier-device');
      music.useDevice(DEVICE);
      spotify.respondEmpty(PLAY);

      await music.play('4uLU6hMCjMI75M1A2tKUQC', 0);

      expect(spotify.requests.map(({ url }) => url)).toContain(PLAY);
    });

    it('waits for the Host Console’s device when it has not reported one yet', async () => {
      spotify.respondEmpty(PLAY);

      const playing = music.play('4uLU6hMCjMI75M1A2tKUQC', 0);
      music.useDevice(DEVICE);
      await playing;

      expect(spotify.requests.map(({ url }) => url)).toContain(PLAY);
    });

    it('gives up on a device well before the server’s playback timeout skips the track', async () => {
      vi.useFakeTimers();

      const playing = music.play('4uLU6hMCjMI75M1A2tKUQC', 0);
      const failed = expect(playing).rejects.toThrow(
        'The Host Console’s player isn’t ready. Reload the Host Console.',
      );
      await vi.advanceTimersByTimeAsync(3_000);

      await failed;
      await expect(playing).rejects.toThrow(MusicSourceError);
    });

    it('tells the Host Blindspot needs Spotify Premium when playing answers 403 PREMIUM_REQUIRED', async () => {
      music.useDevice(DEVICE);
      spotify.respond(PLAY, 'error-premium-required', 403);

      await expect(music.play('4uLU6hMCjMI75M1A2tKUQC', 0)).rejects.toThrow(
        'Blindspot needs Spotify Premium.',
      );
    });

    it('fails when Spotify no longer knows the device', async () => {
      music.useDevice(DEVICE);
      spotify.respond(PLAY, 'error-device-not-found', 404);

      await expect(music.play('4uLU6hMCjMI75M1A2tKUQC', 0)).rejects.toThrow(
        `Spotify answered 404 to ${PLAY}`,
      );
    });

    it('pauses the Host Console’s device', async () => {
      music.useDevice(DEVICE);
      spotify.respondEmpty(PAUSE);

      await music.pause();

      const [request] = spotify.requests.filter(({ url }) => url === PAUSE);
      expect(request?.method).toBe('PUT');
      expect(request?.headers.get('authorization')).toBe(
        'Bearer BQAccessTokenFromTheAuthorizationCode',
      );
    });

    it('pauses nothing before the Host Console reported a device, since nothing plays there', async () => {
      await music.pause();

      expect(spotify.requests.filter(({ url }) => url.includes('/me/player'))).toEqual([]);
    });
  });

  describe('playing a Theme', () => {
    const playerRequests = () =>
      spotify.requests
        .filter(({ url }) => url.includes('/me/player'))
        .map(({ method, url, body }) => ({ method, url, body: body && JSON.parse(body) }));

    it('lists each Theme’s Spotify tracks', () => {
      expect(music.themeTracks).toEqual({
        lobby: ['3UYFcnk2IfDoD7YA1gU6vq', '5kmBGrOWVeqlbnDOTeev1e'],
        reveal: ['5cZHn5iro8TInpLo0UyILQ', '4rzbJ7AsP324TgCv9JgWPV', '6jKPJTiG8uwMjI9A9AoQAd'],
        results: ['7xihPsJw5S5QLsOOHToVDF', '5M44nE6PgwdYcLwj91WPtY'],
      });
    });

    it('plays the Theme’s track whole, from its start, on repeat', async () => {
      music.useDevice(DEVICE);
      spotify.respondEmpty(PLAY).respondEmpty(REPEAT_TRACK);

      await music.playTheme(THEME_TRACK);

      expect(playerRequests()).toEqual([
        {
          method: 'PUT',
          url: PLAY,
          body: { uris: [`spotify:track:${THEME_TRACK}`], position_ms: 0 },
        },
        { method: 'PUT', url: REPEAT_TRACK, body: '' },
      ]);
    });

    it('turns the repeat off before the next Round’s track plays', async () => {
      music.useDevice(DEVICE);
      spotify.respondEmpty(PLAY).respondEmpty(REPEAT_TRACK);
      await music.playTheme(THEME_TRACK);
      spotify.respondEmpty(REPEAT_OFF).respondEmpty(PLAY).respondEmpty(PLAY);

      await music.play('4uLU6hMCjMI75M1A2tKUQC', 42_000);
      await music.play('7ouMYWpwJ422jRcDASZB7P', 0);

      expect(
        playerRequests()
          .slice(2)
          .map(({ url }) => url),
      ).toEqual([REPEAT_OFF, PLAY, PLAY]);
    });

    it('still plays the Round’s track when turning the repeat off fails, and tries again next time', async () => {
      const errors: string[] = [];
      music = new SpotifyMusicSource(auth, spotify.fetch, {
        error: (message) => errors.push(message),
      });
      music.useDevice(DEVICE);
      spotify.respondEmpty(PLAY).respondEmpty(REPEAT_TRACK);
      await music.playTheme(THEME_TRACK);
      spotify
        .failNetwork(REPEAT_OFF)
        .respondEmpty(PLAY)
        .respondEmpty(REPEAT_OFF)
        .respondEmpty(PLAY);

      await music.play('4uLU6hMCjMI75M1A2tKUQC', 42_000);
      await music.play('7ouMYWpwJ422jRcDASZB7P', 0);

      expect(
        playerRequests()
          .slice(2)
          .map(({ url }) => url),
      ).toEqual([REPEAT_OFF, PLAY, REPEAT_OFF, PLAY]);
      expect(errors).toHaveLength(1);
    });

    describe('while other commands are in flight', () => {
      const ROUND_TRACK = '4uLU6hMCjMI75M1A2tKUQC';
      /** The player requests sent, a play by the track it plays. */
      const sent = () =>
        playerRequests().map(({ url, body }) =>
          url === PLAY ? (body as { uris: string[] }).uris[0]?.split(':')[2] : url,
        );
      const settle = () => vi.advanceTimersByTimeAsync(0);

      beforeEach(() => {
        vi.useFakeTimers();
        music.useDevice(DEVICE);
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('plays the Round’s track after a Theme still starting, which never turns its repeat on', async () => {
        const startTheme = spotify.holdEmpty(PLAY);
        const theme = music.playTheme(THEME_TRACK);
        await settle();
        spotify.respondEmpty(PLAY);

        const round = music.play(ROUND_TRACK, 0);
        await settle();
        expect(sent()).toEqual([THEME_TRACK]);

        startTheme();
        await Promise.all([theme, round]);
        expect(sent()).toEqual([THEME_TRACK, ROUND_TRACK]);
      });

      it('turns the repeat off after a Theme’s repeat still in flight, then plays the Round’s track', async () => {
        spotify.respondEmpty(PLAY);
        const repeatTheme = spotify.holdEmpty(REPEAT_TRACK);
        const theme = music.playTheme(THEME_TRACK);
        await settle();
        spotify.respondEmpty(REPEAT_OFF).respondEmpty(PLAY);

        const round = music.play(ROUND_TRACK, 0);
        await settle();
        repeatTheme();
        await Promise.all([theme, round]);

        expect(sent()).toEqual([THEME_TRACK, REPEAT_TRACK, REPEAT_OFF, ROUND_TRACK]);
      });

      it('plays only the Round’s track when both waited for the device', async () => {
        music = new SpotifyMusicSource(auth, spotify.fetch);
        const theme = music.playTheme(THEME_TRACK);
        await settle();
        const round = music.play(ROUND_TRACK, 0);
        await settle();
        spotify.respondEmpty(PLAY);

        music.useDevice(DEVICE);
        await Promise.all([theme, round]);

        expect(sent()).toEqual([ROUND_TRACK]);
      });

      it('plays the Round’s track within a second though turning the repeat off hangs', async () => {
        spotify.respondEmpty(PLAY).respondEmpty(REPEAT_TRACK);
        await music.playTheme(THEME_TRACK);
        spotify.hang(REPEAT_OFF).respondEmpty(PLAY);

        const round = music.play(ROUND_TRACK, 0);
        await vi.advanceTimersByTimeAsync(1_000);

        await round;
        expect(sent().at(-1)).toBe(ROUND_TRACK);
      });

      it('plays the Round’s track within a second though the Theme’s play hangs', async () => {
        spotify.hang(PLAY).respondEmpty(PLAY);
        void music.playTheme(THEME_TRACK);
        await settle();

        const round = music.play(ROUND_TRACK, 0);
        await vi.advanceTimersByTimeAsync(1_000);

        await round;
        expect(sent()).toEqual([THEME_TRACK, ROUND_TRACK]);
      });

      it('pauses a Theme given up on, and holds the Round’s track back until that lands', async () => {
        spotify.respondEmpty(PLAY).respondEmpty(REPEAT_TRACK);
        await music.playTheme(THEME_TRACK);
        const pause = spotify.holdEmpty(PAUSE);
        const stopping = music.stopTheme();
        await settle();
        spotify.respondEmpty(REPEAT_OFF).respondEmpty(PLAY);

        const round = music.play(ROUND_TRACK, 0);
        await settle();
        expect(sent()).toEqual([THEME_TRACK, REPEAT_TRACK, PAUSE]);

        pause();
        await Promise.all([stopping, round]);
        expect(sent().slice(3)).toEqual([REPEAT_OFF, ROUND_TRACK]);
      });

      it('never pauses a Round’s track that replaced the Theme given up on', async () => {
        spotify.respondEmpty(PLAY).respondEmpty(REPEAT_TRACK);
        await music.playTheme(THEME_TRACK);
        spotify.respondEmpty(REPEAT_OFF).respondEmpty(PLAY);
        await music.play(ROUND_TRACK, 0);

        await music.stopTheme();

        expect(sent().at(-1)).toBe(ROUND_TRACK);
      });

      it('starts a Theme only once the Round’s pause has landed', async () => {
        const pause = spotify.holdEmpty(PAUSE);
        const pausing = music.pause();
        await settle();
        spotify.respondEmpty(PLAY).respondEmpty(REPEAT_TRACK);

        const theme = music.playTheme(THEME_TRACK);
        await settle();
        expect(sent()).toEqual([PAUSE]);

        pause();
        await Promise.all([pausing, theme]);
        expect(sent()).toEqual([PAUSE, THEME_TRACK, REPEAT_TRACK]);
      });
    });

    it('fails when Spotify refuses to play it', async () => {
      music.useDevice(DEVICE);
      spotify.respond(PLAY, 'error-device-not-found', 404);

      await expect(music.playTheme(THEME_TRACK)).rejects.toThrow(`Spotify answered 404 to ${PLAY}`);
    });
  });

  describe('the music stopping', () => {
    /** An hour on, past the access token's expiry, so the next call refreshes it. */
    const AN_HOUR = 3_600_000;
    let now: number;
    let auth: SpotifyAuth;

    async function signIn(): Promise<void> {
      const state = new URL(auth.beginSignIn()).searchParams.get('state') ?? '';
      spotify.respond(SPOTIFY_TOKEN_URL, 'token-authorization-code');
      await auth.completeSignIn({ code: 'the-code', state });
    }

    beforeEach(async () => {
      now = 0;
      auth = new SpotifyAuth(TEST_SPOTIFY, spotify.fetch, () => now, { error: () => {} });
      await signIn();
      music = new SpotifyMusicSource(auth, spotify.fetch);
      music.useDevice(DEVICE);
    });

    it('stops the music when Spotify refuses to refresh the Host’s sign-in', async () => {
      now = AN_HOUR;
      spotify.respond(SPOTIFY_TOKEN_URL, 'token-invalid-grant', 400);

      await expect(music.play('4uLU6hMCjMI75M1A2tKUQC', 0)).rejects.toThrow(MusicStoppedError);
    });

    it('reconnects only once the Host has signed in again', async () => {
      now = AN_HOUR;
      spotify.respond(SPOTIFY_TOKEN_URL, 'token-invalid-grant', 400);
      await expect(music.reconnect()).rejects.toThrow(MusicStoppedError);

      await signIn();

      await expect(music.reconnect()).resolves.toBeUndefined();
    });
  });
});
