import { type DynamicModule, Module, type Provider, type Type } from '@nestjs/common';
import { FakeMusicSource } from './fake-music-source.js';
import { FakeSignInController } from './fake-sign-in.controller.js';
import { MUSIC_SOURCE } from './music-source.js';
import type { MusicSourceConfig } from './music-source-config.js';
import { SPOTIFY_FETCH, SpotifyAuth } from './spotify/spotify-auth.js';
import { SpotifyMusicSource } from './spotify/spotify-music-source.js';
import { SpotifyPlaybackController } from './spotify/spotify-playback.controller.js';
import { SpotifySignInController } from './spotify/spotify-sign-in.controller.js';

/** Provides the `MusicSource` under its Symbol token, for the source the server started with. */
@Module({})
export class MusicModule {
  static forRoot(config: MusicSourceConfig): DynamicModule {
    const { providers, controllers = [] } = wiring(config);
    return {
      module: MusicModule,
      global: true,
      controllers,
      providers,
      exports: [MUSIC_SOURCE],
    };
  }
}

function wiring(config: MusicSourceConfig): { providers: Provider[]; controllers?: Type[] } {
  switch (config.kind) {
    case 'fake':
      return {
        controllers: [FakeSignInController],
        providers: [{ provide: MUSIC_SOURCE, useFactory: () => new FakeMusicSource() }],
      };
    case 'spotify': {
      const { clientId, redirectUri } = config;
      return {
        controllers: [SpotifySignInController, SpotifyPlaybackController],
        providers: [
          { provide: SPOTIFY_FETCH, useValue: globalThis.fetch.bind(globalThis) },
          {
            provide: SpotifyAuth,
            inject: [SPOTIFY_FETCH],
            useFactory: (fetch: typeof globalThis.fetch) =>
              new SpotifyAuth({ clientId, redirectUri }, fetch, Date.now),
          },
          {
            provide: SpotifyMusicSource,
            inject: [SpotifyAuth, SPOTIFY_FETCH],
            useFactory: (auth: SpotifyAuth, fetch: typeof globalThis.fetch) =>
              new SpotifyMusicSource(auth, fetch),
          },
          // The playback controller reports the Host Console's device to this same instance.
          { provide: MUSIC_SOURCE, useExisting: SpotifyMusicSource },
        ],
      };
    }
  }
}
