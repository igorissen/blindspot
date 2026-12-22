import 'reflect-metadata';
import type { INestApplication, LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule, type AppOptions } from './app.module.js';

export interface ServerOptions extends AppOptions {
  port: number;
  /** Nest's log levels; silent when left out. */
  logger?: LogLevel[];
}

/** Starts Blindspot on every interface, so phones on the LAN can reach the Player Controller. */
export async function startServer({
  port,
  logger,
  ...appOptions
}: ServerOptions): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.forRoot(appOptions), { logger: logger ?? false });
  await app.listen(port);
  return app;
}
