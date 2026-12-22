import { type DynamicModule, Module } from '@nestjs/common';
import { FakeMusicSource } from './fake-music-source.js';
import { MUSIC_SOURCE, type MusicSource } from './music-source.js';
import type { MusicSourceKind } from './music-source-kind.js';

/** Provides the `MusicSource` under its Symbol token, for the kind the server started with. */
@Module({})
export class MusicModule {
  static forRoot(kind: MusicSourceKind): DynamicModule {
    const factories: Record<MusicSourceKind, () => MusicSource> = {
      fake: () => new FakeMusicSource(),
    };
    return {
      module: MusicModule,
      global: true,
      providers: [{ provide: MUSIC_SOURCE, useFactory: factories[kind] }],
      exports: [MUSIC_SOURCE],
    };
  }
}
