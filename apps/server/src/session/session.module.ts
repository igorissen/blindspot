import { type DynamicModule, Module } from '@nestjs/common';
import { CLOCK, systemClock } from './clock.js';
import { SessionGateway } from './session.gateway.js';
import { JOIN_URL, SessionStore } from './session.store.js';

@Module({})
export class SessionModule {
  static forRoot(joinUrl: string): DynamicModule {
    return {
      module: SessionModule,
      providers: [
        { provide: CLOCK, useValue: systemClock },
        { provide: JOIN_URL, useValue: joinUrl },
        SessionStore,
        SessionGateway,
      ],
    };
  }
}
