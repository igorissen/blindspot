import type { PlaylistSummary, SignIn } from '@blindspot/shared';
import type { LoadedPlaylist, MusicSource } from '../music-source.js';
import type { SpotifyAuth } from './spotify-auth.js';

/** Spotify behind the `MusicSource` seam (ADR 0001). So far it only signs the Host in. */
export class SpotifyMusicSource implements MusicSource {
  constructor(private readonly auth: SpotifyAuth) {}

  signIn(): SignIn {
    return this.auth.signIn();
  }

  async listPlaylists(): Promise<PlaylistSummary[]> {
    throw new Error('Listing Spotify Playlists is not built yet.');
  }

  async loadPlaylist(): Promise<LoadedPlaylist> {
    throw new Error('Loading a Spotify Playlist is not built yet.');
  }

  async play(): Promise<void> {
    throw new Error('Playing through Spotify is not built yet.');
  }

  async pause(): Promise<void> {
    throw new Error('Pausing Spotify is not built yet.');
  }
}
