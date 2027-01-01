import { defineConfig } from 'vitest/config';

/** Unit tests for the e2e support code; the Playwright scenarios live in tests/. */
export default defineConfig({
  test: {
    include: ['unit/**/*.test.ts'],
    coverage: { include: ['support/port.ts'] },
  },
});
