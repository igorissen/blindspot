import { Module } from '@nestjs/common';
import { CLOCK, systemClock } from './clock.js';
import { SessionGateway } from './session.gateway.js';
import { SessionStore } from './session.store.js';

@Module({
  providers: [{ provide: CLOCK, useValue: systemClock }, SessionStore, SessionGateway],
})
export class SessionModule {}
