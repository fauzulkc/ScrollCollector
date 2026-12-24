import { defineConfig } from 'vitest/config';

export default defineConfig({
  // No test takes a second alone. The limits are for computers that are slow or busy with other things.
  test: { include: ['test/**/*.test.{js,jsx}'], testTimeout: 30_000, hookTimeout: 30_000, setupFiles: ['test/helpers/patience.js', 'test/helpers/no-surprises.js'] },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } }
});
