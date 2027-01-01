/** The Host's port: their registered Spotify redirect URI names it (ADR 0004). */
const DEFAULT_PORT = 8888;

/**
 * Reads `BLINDSPOT_PORT`, which only e2e sets (ADR 0005), and falls back to 8888 when it is blank.
 * Refuses to start on anything but a whole number from 1024 to 65535.
 */
export function serverPortFrom(env: NodeJS.ProcessEnv): number {
  const value = env['BLINDSPOT_PORT']?.trim();
  if (!value) return DEFAULT_PORT;
  const port = /^\d+$/.test(value) ? Number(value) : NaN;
  if (port >= 1024 && port <= 65535) return port;
  throw new Error(`BLINDSPOT_PORT must be a whole number from 1024 to 65535, not "${value}".`);
}
