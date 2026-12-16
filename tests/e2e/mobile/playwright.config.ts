import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';
import base from '../../../playwright.config';

/**
 * Phone testing (MG-180): Pixel on Chromium and iPhone on WebKit. Run from the repo root with
 * `npx playwright test -c tests/e2e/mobile/playwright.config.ts`. Files are `*.phone.ts` so the
 * desktop suite does not pick them up. `MG180_TLS=1 ... --project=iphone` serves the storefront over
 * https (see tls-proxy.mjs), which WebKit needs.
 */
const root = process.cwd();
const TLS = !!process.env['MG180_TLS'];
const appOrigin = TLS ? 'https://localhost:3443' : E2E_APP_ORIGIN;
const server = base.webServer as { env: Record<string, string> };
const app = { ...server, cwd: root, env: { ...server.env, APP_ORIGIN: appOrigin } };
const proxy = {
  command: 'node tests/e2e/mobile/tls-proxy.mjs',
  port: 3443,
  cwd: root,
  reuseExistingServer: false,
};
const phone = { testMatch: /mobile\/.*\.phone\.ts/, dependencies: ['seed'] };

export default defineConfig({
  ...base,
  testDir: '..',
  outputDir: resolve(root, 'test-results/mg180-pw'),
  webServer: (TLS ? [app, proxy] : app) as never,
  projects: [
    { ...base.projects![0]! },
    {
      name: 'seed',
      testMatch: /mobile\/seed\.setup\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
    {
      name: 'pixel',
      ...phone,
      use: { ...devices['Pixel 7'], channel: 'chrome', baseURL: appOrigin },
    },
    {
      name: 'iphone',
      ...phone,
      use: { ...devices['iPhone 13'], baseURL: appOrigin, ignoreHTTPSErrors: TLS },
    },
  ],
});
