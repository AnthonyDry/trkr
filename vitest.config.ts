import { configDefaults, defineConfig } from 'vitest/config';

// The end-to-end tests measure real-time audio, so they run on their own
// (vitest.e2e.config.ts), not alongside the other test files.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts', 'plugins/*/test/**/*.test.ts'],
    exclude: [...configDefaults.exclude, 'test/e2e.test.ts'],
  },
});
