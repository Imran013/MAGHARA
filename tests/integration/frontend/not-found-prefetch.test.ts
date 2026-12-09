import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * MG-020 finding 1 regression: a 404 page must not trigger an endless client prefetch loop
 * (Next 16.5.1 re-prefetched proxy-rewritten nav links ~1,000 times per second on the not-found
 * shell). Drives a real Chrome over the DevTools protocol against the standalone build; it is
 * skipped when `npm run build` has not run or no Chrome is installed (CHROME_BIN overrides).
 */
const ROOT = resolve(import.meta.dirname, '../../..');
const STANDALONE = join(ROOT, '.next/standalone/server.js');
const CHROME = [
  process.env['CHROME_BIN'],
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((p): p is string => typeof p === 'string' && p !== '' && existsSync(p));
const runnable = existsSync(STANDALONE) && CHROME !== undefined;

const MAX_REQUESTS = 30;
const SETTLE_MS = 3000;

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const srv = createServer();
    srv.once('error', fail);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
      srv.close(() => ok(port));
    });
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = () => randomBytes(32).toString('hex');

async function waitFor(url: string, tries = 60): Promise<void> {
  for (let i = 0; i < tries; i++) {
    try {
      await fetch(url);
      return;
    } catch {
      await sleep(250);
    }
  }
  throw new Error(`not reachable: ${url}`);
}

/** Opens `url` in a fresh headless Chrome and counts requests until SETTLE_MS after the load event. */
async function countRequests(debugPort: number, profile: string, url: string): Promise<number> {
  const chrome = spawn(
    CHROME as string,
    [
      '--headless=new',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--disable-gpu',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  try {
    await waitFor(`http://127.0.0.1:${debugPort}/json/version`);
    const tabs = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()) as {
      type: string;
      webSocketDebuggerUrl: string;
    }[];
    const tab = tabs.find((t) => t.type === 'page');
    if (!tab) throw new Error('no page target');
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise<void>((ok, fail) => {
      ws.onopen = () => ok();
      ws.onerror = () => fail(new Error('devtools socket'));
    });
    let requests = 0;
    let loaded = false;
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { method?: string };
      if (m.method === 'Network.requestWillBeSent') requests += 1;
      if (m.method === 'Page.loadEventFired') loaded = true;
    };
    let id = 0;
    const send = (method: string, params: object = {}) =>
      ws.send(JSON.stringify({ id: ++id, method, params }));
    send('Network.enable');
    send('Page.enable');
    send('Page.navigate', { url });
    for (let i = 0; i < 100 && !loaded; i++) await sleep(100);
    await sleep(SETTLE_MS);
    ws.close();
    return requests;
  } finally {
    chrome.kill();
  }
}

describe.skipIf(!runnable)('404 pages do not loop on client prefetch (browser)', () => {
  let server: ChildProcess;
  let base = '';
  let tmp = '';
  let debugPort = 0;

  beforeAll(async () => {
    const port = await freePort();
    debugPort = await freePort();
    tmp = mkdtempSync(join(tmpdir(), 'maghara-nf-'));
    base = `http://localhost:${port}`;
    const standaloneDir = join(ROOT, '.next/standalone');
    if (!existsSync(join(standaloneDir, '.next/static'))) {
      cpSync(join(ROOT, '.next/static'), join(standaloneDir, '.next/static'), { recursive: true });
    }
    if (existsSync(join(ROOT, 'public')) && !existsSync(join(standaloneDir, 'public'))) {
      cpSync(join(ROOT, 'public'), join(standaloneDir, 'public'), { recursive: true });
    }
    server = spawn('node', [STANDALONE], {
      cwd: standaloneDir,
      stdio: 'ignore',
      env: {
        PATH: process.env['PATH'] ?? '',
        // 0.0.0.0, not a loopback name: loopback HOSTNAME makes NextURL loop on redirects (finding 3).
        HOSTNAME: '0.0.0.0',
        PORT: String(port),
        NODE_ENV: 'production',
        APP_ENV: 'development',
        APP_ORIGIN: base,
        ADMIN_ORIGIN: `http://admin.localhost:${port}`,
        DATABASE_URL: 'postgres://unused',
        CURSOR_SECRET: hex(),
        TOTP_ENC_KEY: hex(),
        LOG_HMAC_KEY: hex(),
        PAYMENT_PROVIDER: 'sandbox',
        SANDBOX_WEBHOOK_SECRET: hex(),
        MAIL_FROM: 'no-reply@example.test',
        MEDIA_ROOT: join(tmp, 'media'),
        LOG_LEVEL: 'silent',
        NEXT_TELEMETRY_DISABLED: '1',
      },
    });
    await waitFor(`${base}/`);
  }, 60_000);

  afterAll(() => {
    server?.kill();
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it.each(['/en/xx', '/en/a/b', '/xx', '/a/b'])(
    '%s settles with fewer than 30 requests',
    async (path) => {
      const count = await countRequests(
        debugPort,
        join(tmp, `profile-${randomBytes(4).toString('hex')}`),
        `${base}${path}`,
      );
      expect(count).toBeLessThan(MAX_REQUESTS);
    },
    30_000,
  );
});
