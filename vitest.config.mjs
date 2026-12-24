import { defineConfig } from 'vitest/config';

export default defineConfig({
  // No test takes a second alone. The limit is for computers that are slow or busy with other things.
  test: { include: ['test/**/*.test.{js,jsx}'], testTimeout: 30_000 },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } }
});
