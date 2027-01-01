import { DISPLAYS } from '@blindspot/shared';
import { Logger } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { musicSourceConfigFrom } from './music/music-source-config.js';
import { serverPortFrom } from './server-port.js';
import { joinUrlFrom } from './session/join-url.js';
import { startServer } from './server.js';

/** The repo root's gitignored `.env`. Variables already set in the environment win over it. */
const ENV_FILE = fileURLToPath(new URL('../../../.env', import.meta.url));

if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

/** 8888 unless e2e moves it (ADR 0004, amended by ADR 0005). */
const PORT = serverPortFrom(process.env);
/** Angular's default output path for the `web` project in apps/web/angular.json: change both together. */
const CLIENT_DIR = fileURLToPath(new URL('../../web/dist/web/browser', import.meta.url));

await startServer({
  port: PORT,
  clientDir: CLIENT_DIR,
  musicSource: musicSourceConfigFrom(process.env),
  joinUrl: joinUrlFrom(process.env, PORT),
  logger: ['log', 'warn', 'error'],
});

const logger = new Logger('Blindspot');
for (const display of DISPLAYS) {
  logger.log(`/${display}: http://127.0.0.1:${PORT}/${display}`);
}
