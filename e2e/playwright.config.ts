import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { e2ePort } from './support/port.js';

const CI = Boolean(process.env.CI);
/** The smoke test, run once per engine; every other spec is a scenario. */
const SMOKE = 'displays.spec.ts';

/**
 * This worktree's own port, saved in the gitignored e2e/.port, so parallel runs never share a server (ADR 0005).
 * Playwright loads this config again in every worker: they inherit the port through the environment
 * instead of picking one while the server already holds it.
 */
if (!process.env['BLINDSPOT_PORT']?.trim()) {
  process.env['BLINDSPOT_PORT'] = String(
    await e2ePort(fileURLToPath(new URL('.port', import.meta.url))),
  );
}
const ORIGIN = `http://127.0.0.1:${process.env['BLINDSPOT_PORT']}`;

/**
 * End-to-end tests against the built app, served on this worktree's port.
 * The server only starts: build first (`npm run build && npm run e2e`).
 */
export default defineConfig({
  testDir: 'tests',
  forbidOnly: CI,
  // One server holds one Session, so tests run one at a time rather than share it.
  workers: 1,
  reporter: CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: ORIGIN,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run serve -w @blindspot/server',
    cwd: '..',
    url: `${ORIGIN}/host`,
    env: { MUSIC_SOURCE: 'fake', BLINDSPOT_PORT: process.env['BLINDSPOT_PORT'] },
    // Never someone else's server: a reused one could be another worktree's branch.
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    { name: 'chromium', testMatch: SMOKE, use: devices['Desktop Chrome'] },
    { name: 'webkit', testMatch: SMOKE, use: devices['Desktop Safari'] },
    // Scenarios: the Host Console and Board in Chromium, Players on emulated phones (support/phones.ts).
    { name: 'scenarios', testIgnore: SMOKE, use: devices['Desktop Chrome'] },
  ],
});
