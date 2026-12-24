import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['test/**/*.test.{js,jsx}'] }, oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } } });
