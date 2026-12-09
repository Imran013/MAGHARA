import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetConfigCache } from '@/server/config';
import { defineRoute, json, type RouteGuard } from '@/server/http';
import { AppError } from '@/server/shared';
import { makeDeps, ORIGIN, post, hostReq } from '../../helpers/http';

const SQL_MESSAGE = 'SELECT secret FROM x at /app/src/server/db.ts password=hunter2';

function route(handler: () => Response | Promise<Response>, guards: readonly RouteGuard[] = []) {
  const t = makeDeps();
  const h = defineRoute({ route: '/api/v1/things', auth: 'public', guards, deps: t.deps, handler });
  return { h, ...t };
}

describe('SEC-13 errors (VC-M0-11)', () => {
  it('returns only type, title, status and requestId for an unexpected error', async () => {
    const { h } = route(() => {
      throw new Error(SQL_MESSAGE);
    });
    const res = await h(post('/api/v1/things', {}, { 'x-request-id': 'req-internal-1' }));
    expect(res.status).toBe(500);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    const text = await res.text();
    for (const leaked of ['SELECT', '/app/', 'node_modules', 'hunter2', 'at ', 'stack']) {
      expect(text).not.toContain(leaked);
    }
    expect(JSON.parse(text)).toEqual({
      type: `${ORIGIN}/problems/internal`,
      title: 'Internal server error',
      status: 500,
      requestId: 'req-internal-1',
    });
  });

  it('logs name and stack frames but never the error message', async () => {
    const { h, lines } = route(() => {
      throw new TypeError(SQL_MESSAGE);
    });
    await h(post('/api/v1/things', {}));
    const entry = lines().find((l) => l['msg'] === 'unhandled error');
    expect(entry).toBeDefined();
    const err = entry?.['err'] as { type: string; stack: string };
    expect(err.type).toBe('TypeError');
    expect(err.stack).toMatch(/errors-fail-closed\.test\.ts:\d+:\d+/);
    expect(JSON.stringify(lines())).not.toContain('hunter2');
    expect(JSON.stringify(lines())).not.toContain('SELECT secret');
  });

  it('does not let a crafted message inject fake stack frames', async () => {
    const { h, lines } = route(() => {
      throw new Error('boom\n    at password=hunter2');
    });
    await h(post('/api/v1/things', {}));
    expect(JSON.stringify(lines())).not.toContain('hunter2');
  });

  it('logs a non-Error throw without its value', async () => {
    const { h, lines } = route(() => {
      throw 'token=abc123';
    });
    const res = await h(post('/api/v1/things', {}));
    expect(res.status).toBe(500);
    expect(JSON.stringify(lines())).not.toContain('abc123');
  });

  it('keeps AppError details (client-safe by construction) on 4xx', async () => {
    const { h } = route(() => {
      throw new AppError('conflict', 'Already exists.');
    });
    const res = await h(post('/api/v1/things', {}));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { detail: string }).detail).toBe('Already exists.');
  });
});

describe('guards fail closed', () => {
  it('denies and skips the handler when a guard throws an unexpected error', async () => {
    const handler = vi.fn(() => json({ ok: true }));
    const { h } = route(handler, [
      () => {
        throw new Error('auth backend unreachable');
      },
    ]);
    const res = await h(post('/api/v1/things', {}));
    expect(res.status).toBe(500);
    expect(handler).not.toHaveBeenCalled();
  });

  it('denies when an async guard rejects', async () => {
    const handler = vi.fn(() => json({ ok: true }));
    const { h } = route(handler, [() => Promise.reject(new Error('x'))]);
    expect((await h(post('/api/v1/things', {}))).status).toBe(500);
    expect(handler).not.toHaveBeenCalled();
  });

  it('maps a guard AppError to its status and skips the handler', async () => {
    const handler = vi.fn(() => json({ ok: true }));
    const { h } = route(handler, [
      () => {
        throw new AppError('forbidden', 'No.');
      },
    ]);
    expect((await h(post('/api/v1/things', {}))).status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('runs guards after CSRF, so a cross-origin request never reaches them', async () => {
    const guard = vi.fn();
    const { h } = route(() => json({}), [guard]);
    await h(post('/api/v1/things', {}, { origin: 'https://evil.example' }));
    expect(guard).not.toHaveBeenCalled();
  });
});

describe('invalid configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetConfigCache();
  });

  it('answers with a bare problem+json, logs key names only and never a secret value', async () => {
    resetConfigCache();
    const leaky = 'LEAKED-SECRET-VALUE-1234567890';
    for (const k of Object.keys(process.env)) {
      if (
        /^(APP_|CURSOR_|TOTP_|LOG_|SANDBOX_|MAIL_|MEDIA_|PAYMENT|JOBS_|DATABASE_|TRUSTED_)/.test(k)
      ) {
        vi.stubEnv(k, undefined as unknown as string);
      }
    }
    vi.stubEnv('APP_ENV', 'test');
    vi.stubEnv('CURSOR_SECRET', leaky);
    const writes: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk));
      return true;
    });
    const h = defineRoute({
      route: '/api/v1/things',
      auth: 'public',
      handler: () => json({ ok: true }),
    });
    const res = await h(
      hostReq(`${ORIGIN}/api/v1/things`, { headers: { 'x-request-id': 'req-cfg-0001' } }),
    );
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toEqual({
      type: 'about:blank',
      title: 'Internal server error',
      status: 500,
      requestId: 'req-cfg-0001',
    });
    const logged = writes.join('');
    expect(logged).toContain('config.invalid');
    expect(logged).toContain('CURSOR_SECRET');
    expect(logged).not.toContain(leaky);
  });
});
