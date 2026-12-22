import { type DynamicModule, Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { SessionModule } from './session/session.module.js';

export interface AppOptions {
  /** The built Angular app: its index.html answers every display route. */
  clientDir: string;
}

@Module({})
export class AppModule {
  static forRoot({ clientDir }: AppOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [ServeStaticModule.forRoot({ rootPath: clientDir }), SessionModule],
    };
  }
}
