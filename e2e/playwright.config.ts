import { defineConfig, devices } from '@playwright/test';

const CI = Boolean(process.env.CI);
/** The smoke test, run once per engine; every other spec is a scenario. */
const SMOKE = 'displays.spec.ts';

/**
 * End-to-end tests against the built app on its one port (ADR 0004).
 * In CI the build step has already run, so the server only starts; locally `npm start` builds first.
 */
export default defineConfig({
  testDir: 'tests',
  forbidOnly: CI,
  // One server holds one Session, so tests run one at a time rather than share it.
  workers: 1,
  reporter: CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:8888',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: CI ? 'npm run serve -w @blindspot/server' : 'npm start',
    cwd: '..',
    url: 'http://127.0.0.1:8888/host',
    env: { MUSIC_SOURCE: 'fake' },
    reuseExistingServer: !CI,
    timeout: 180_000,
  },
  projects: [
    { name: 'chromium', testMatch: SMOKE, use: devices['Desktop Chrome'] },
    { name: 'webkit', testMatch: SMOKE, use: devices['Desktop Safari'] },
    // Scenarios: the Host Console and Board in Chromium, Players on emulated phones (support/phones.ts).
    { name: 'scenarios', testIgnore: SMOKE, use: devices['Desktop Chrome'] },
  ],
});
