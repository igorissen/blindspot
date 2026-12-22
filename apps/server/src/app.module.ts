import { type DynamicModule, Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { MusicModule } from './music/music.module.js';
import type { MusicSourceConfig } from './music/music-source-config.js';
import { SessionModule } from './session/session.module.js';

export interface AppOptions {
  /** The built Angular app: its index.html answers every display route. */
  clientDir: string;
  /** Where the music comes from, read from `MUSIC_SOURCE` and `.env`. */
  musicSource: MusicSourceConfig;
  /** The URL a Player opens on their phone to join, shown as a QR code on the Board. */
  joinUrl: string;
}

@Module({})
export class AppModule {
  static forRoot({ clientDir, musicSource, joinUrl }: AppOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ServeStaticModule.forRoot({ rootPath: clientDir }),
        MusicModule.forRoot(musicSource),
        SessionModule.forRoot(joinUrl),
      ],
    };
  }
}
