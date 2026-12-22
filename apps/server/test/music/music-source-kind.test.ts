import { describe, expect, it } from 'vitest';
import { musicSourceKindFrom } from '../../src/music/music-source-kind.js';

describe('reading MUSIC_SOURCE at startup', () => {
  it('runs with the in-memory fake under MUSIC_SOURCE=fake, without Spotify credentials', () => {
    expect(musicSourceKindFrom({ MUSIC_SOURCE: 'fake' })).toBe('fake');
  });

  it('refuses to start without MUSIC_SOURCE while Spotify is not supported', () => {
    expect(() => musicSourceKindFrom({})).toThrow('Set MUSIC_SOURCE=fake');
  });

  it('refuses a music source it does not know', () => {
    expect(() => musicSourceKindFrom({ MUSIC_SOURCE: 'cassette' })).toThrow(
      'Unknown MUSIC_SOURCE "cassette": use one of fake.',
    );
  });
});
