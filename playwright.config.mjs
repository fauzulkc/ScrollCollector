import { defineConfig } from '@playwright/test';

// Every test starts its own Chrome for Testing with the built extension, so they can run side by side.
export default defineConfig({
  testDir: './test/browser',
  testMatch: '**/*.spec.js',
  timeout: 60_000,
  workers: process.env.CI ? 2 : 4,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: { trace: 'retain-on-failure' }
});
