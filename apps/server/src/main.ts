import { DISPLAYS } from '@blindspot/shared';
import { Logger } from '@nestjs/common';
import { fileURLToPath } from 'node:url';
import { musicSourceKindFrom } from './music/music-source-kind.js';
import { startServer } from './server.js';

/** One port, because the Host's registered Spotify redirect URI names it (ADR 0004). */
const PORT = 8888;
/** Angular's default output path for the `web` project in apps/web/angular.json: change both together. */
const CLIENT_DIR = fileURLToPath(new URL('../../web/dist/web/browser', import.meta.url));

await startServer({
  port: PORT,
  clientDir: CLIENT_DIR,
  musicSource: musicSourceKindFrom(process.env),
  logger: ['log', 'warn', 'error'],
});

const logger = new Logger('Blindspot');
for (const display of DISPLAYS) {
  logger.log(`/${display}: http://127.0.0.1:${PORT}/${display}`);
}
