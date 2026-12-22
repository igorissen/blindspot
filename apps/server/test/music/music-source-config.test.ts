import { describe, expect, it } from 'vitest';
import { musicSourceConfigFrom } from '../../src/music/music-source-config.js';

const SPOTIFY_ENV = {
  MUSIC_SOURCE: 'spotify',
  SPOTIFY_CLIENT_ID: 'abc123',
  SPOTIFY_REDIRECT_URI: 'http://127.0.0.1:8888/callback',
};

describe('reading the music source at startup', () => {
  it('runs with the in-memory fake under MUSIC_SOURCE=fake, without Spotify credentials', () => {
    expect(musicSourceConfigFrom({ MUSIC_SOURCE: 'fake' })).toEqual({ kind: 'fake' });
  });

  it('runs with Spotify under MUSIC_SOURCE=spotify, with the Client ID and redirect URI from .env', () => {
    expect(musicSourceConfigFrom(SPOTIFY_ENV)).toEqual({
      kind: 'spotify',
      clientId: 'abc123',
      redirectUri: 'http://127.0.0.1:8888/callback',
    });
  });

  it('refuses to start without MUSIC_SOURCE', () => {
    expect(() => musicSourceConfigFrom({})).toThrow(
      'Set MUSIC_SOURCE to spotify or fake to run Blindspot.',
    );
  });

  it('refuses a music source it does not know', () => {
    expect(() => musicSourceConfigFrom({ MUSIC_SOURCE: 'cassette' })).toThrow(
      'Unknown MUSIC_SOURCE "cassette": use one of fake, spotify.',
    );
  });

  it.each(['SPOTIFY_CLIENT_ID', 'SPOTIFY_REDIRECT_URI'])(
    'refuses to start with Spotify when %s is missing',
    (name) => {
      expect(() => musicSourceConfigFrom({ ...SPOTIFY_ENV, [name]: '' })).toThrow(
        `Set ${name} in .env to run Blindspot with Spotify: see .env.example.`,
      );
    },
  );

  it('refuses a redirect URI that does not end at the server’s /callback', () => {
    expect(() =>
      musicSourceConfigFrom({ ...SPOTIFY_ENV, SPOTIFY_REDIRECT_URI: 'http://127.0.0.1:8888/cb' }),
    ).toThrow('SPOTIFY_REDIRECT_URI must end in /callback, like http://127.0.0.1:8888/callback.');
  });
});
