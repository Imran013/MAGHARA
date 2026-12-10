import { defineConfig, devices } from '@playwright/test';
import { E2E_ADMIN_ORIGIN, E2E_PORT, e2eEnv } from './scripts/e2e/env';

const CI = !!process.env.CI;

/**
 * Admin E2E (MG-090). The app runs as a production build against a scratch PGlite database created by
 * scripts/e2e/setup.ts under the OS temp dir. System Chrome locally (no browser download).
 * `*.localhost` resolves to loopback in Chrome, so the admin origin needs no hosts-file entry.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  // Sign-ins share one DB and the per-IP/email rate limits; keep the suite serial and deterministic.
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 2 : 0,
  reporter: CI ? [['html', { open: 'never' }], ['github']] : 'list',
  timeout: 30_000,
  use: {
    baseURL: E2E_ADMIN_ORIGIN,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
    locale: 'az-AZ',
    timezoneId: 'Asia/Baku',
  },
  projects: [
    {
      name: 'setup',
      testMatch: /auth\.setup\.ts/,
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
    {
      name: 'chrome',
      testMatch: /.*\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
  webServer: {
    command:
      'node --conditions react-server --import tsx scripts/e2e/setup.ts && npx next build && npx next start -p ' +
      E2E_PORT,
    url: `${E2E_ADMIN_ORIGIN}/admin/giris`,
    // Always a fresh scratch database: never reuse a running server.
    reuseExistingServer: false,
    timeout: 600_000,
    env: e2eEnv(),
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
