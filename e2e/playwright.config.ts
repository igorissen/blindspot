import { defineConfig, devices } from '@playwright/test';

const CI = Boolean(process.env.CI);

/**
 * End-to-end tests against the built app on its one port (ADR 0004).
 * In CI the build step has already run, so the server only starts; locally `npm start` builds first.
 */
export default defineConfig({
  testDir: 'tests',
  forbidOnly: CI,
  retries: CI ? 1 : 0,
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
    // The smoke test, once per engine.
    { name: 'chromium', testMatch: 'displays.spec.ts', use: devices['Desktop Chrome'] },
    { name: 'webkit', testMatch: 'displays.spec.ts', use: devices['Desktop Safari'] },
    // Scenarios: the Host Console and Board in Chromium, Players on emulated phones (support/phones.ts).
    { name: 'scenarios', testIgnore: 'displays.spec.ts', use: devices['Desktop Chrome'] },
  ],
});
