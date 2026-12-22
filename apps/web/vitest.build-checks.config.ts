import { defineConfig } from 'vitest/config';

/** Checks on the production build output, separate from the `ng test` unit tests. */
export default defineConfig({
  test: {
    include: ['build-checks/**/*.test.ts'],
    environment: 'node',
  },
});
