import { describe, expect, it, vi } from 'vitest';
import { defineRoute, json } from '@/server/http';
import {
  ADMIN_ORIGIN,
  FAKE_DB,
  makeDeps,
  ORIGIN,
  originFor,
  post,
  hostReq,
} from '../../helpers/http';

const get = (origin: string, path: string, headers: Record<string, string> = {}) =>
  hostReq(`${origin}${path}`, { headers });

describe('ctx.db (MG-029 #7)', () => {
  it('hands the resolved database to the handler', async () => {
    const { deps } = makeDeps();
    const seen = vi.fn();
    const h = defineRoute({
      route: '/api/v1/things',
      auth: 'public',
      deps,
      handler: ({ ctx }) => {
        seen(ctx.db);
        return json({ ok: true });
      },
    });
    expect((await h(get(ORIGIN, '/api/v1/things'))).status).toBe(200);
    expect(seen).toHaveBeenCalledWith(FAKE_DB);
  });

  it('answers a problem (no detail) when the database cannot be resolved', async () => {
    const { deps } = makeDeps({
      db: () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.5')),
    });
    const h = defineRoute({
      route: '/api/v1/things',
      auth: 'public',
      deps,
      handler: () => json({}),
    });
    const res = await h(get(ORIGIN, '/api/v1/things'));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('10.0.0.5');
  });

  it('db: false skips resolution and gives a stub that throws on use', async () => {
    const resolver = vi.fn(() => Promise.resolve(FAKE_DB));
    const { deps } = makeDeps({ db: resolver });
    const h = defineRoute({
      route: '/api/health/x',
      auth: 'public',
      db: false,
      deps,
      handler: ({ ctx }) => {
        expect(() => (ctx.db as unknown as { select: unknown }).select).toThrow(/db: false/);
        return json({ ok: true });
      },
    });
    expect((await h(get(ORIGIN, '/api/health/x'))).status).toBe(200);
    expect(resolver).not.toHaveBeenCalled();
  });
});

describe('inbound deadline (SEC-11, MG-029 #9)', () => {
  it('answers 503 problem+json with Retry-After when the handler is too slow', async () => {
    const { deps } = makeDeps({ deadlineMs: 20 });
    const h = defineRoute({
      route: '/api/v1/slow',
      auth: 'public',
      deps,
      handler: () => new Promise<Response>((r) => setTimeout(() => r(json({})), 500)),
    });
    const res = await h(get(ORIGIN, '/api/v1/slow'));
    expect(res.status).toBe(503);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(res.headers.get('retry-after')).toBe('5');
    expect(await res.json()).toMatchObject({ type: `${ORIGIN}/problems/service-unavailable` });
  });

  it('logs request.after_deadline (no payload) when the handler finishes late or fails late', async () => {
    for (const late of ['ok', 'error'] as const) {
      const { deps, lines } = makeDeps({ deadlineMs: 10 });
      const h = defineRoute({
        route: '/api/v1/slow',
        auth: 'public',
        deps,
        handler: () =>
          new Promise<Response>((resolve, reject) =>
            setTimeout(
              () =>
                late === 'ok' ? resolve(json({ secret: 1 })) : reject(new Error('boom-secret')),
              60,
            ),
          ),
      });
      expect((await h(get(ORIGIN, '/api/v1/slow'))).status).toBe(503);
      await new Promise((r) => setTimeout(r, 120));
      const hits = lines().filter((l) => l.event === 'request.after_deadline');
      expect(hits).toHaveLength(1);
      expect(JSON.stringify(hits[0])).not.toMatch(/secret|boom/);
    }
  });

  it('does not interfere with a fast handler', async () => {
    const { deps } = makeDeps({ deadlineMs: 1000 });
    const h = defineRoute({
      route: '/api/v1/fast',
      auth: 'public',
      deps,
      handler: () => json({ a: 1 }),
    });
    expect((await h(get(ORIGIN, '/api/v1/fast'))).status).toBe(200);
  });
});

describe('host gate and CSRF origin per route group (ADR-016, MG-029 #6)', () => {
  const mk = (route: string) => {
    const { deps } = makeDeps();
    return defineRoute({ route, auth: 'public', deps, handler: () => json({ ok: true }) });
  };

  it('serves admin routes on the admin host only', async () => {
    const h = mk('/api/v1/admin/things');
    expect((await h(get(ADMIN_ORIGIN, '/api/v1/admin/things'))).status).toBe(200);
    const onStorefront = await h(get(ORIGIN, '/api/v1/admin/things'));
    expect(onStorefront.status).toBe(404);
    expect((await onStorefront.json()) as { type: string }).toMatchObject({
      type: `${ORIGIN}/problems/not-found`,
    });
  });

  it('refuses storefront routes on the admin host and unknown hosts', async () => {
    const h = mk('/api/v1/things');
    expect((await h(get(ORIGIN, '/api/v1/things'))).status).toBe(200);
    expect((await h(get(ADMIN_ORIGIN, '/api/v1/things'))).status).toBe(404);
    expect((await h(get('https://evil.example', '/api/v1/things'))).status).toBe(404);
  });

  it('lets health probes through on any host', async () => {
    const h = mk('/api/health/ready');
    expect((await h(get('http://10.0.0.7:3000', '/api/health/ready'))).status).toBe(200);
  });

  it('admin mutations need Origin == ADMIN_ORIGIN; the storefront origin is rejected', async () => {
    const h = mk('/api/v1/admin/things');
    const ok = await h(post('/api/v1/admin/things', { a: 1 }));
    expect(ok.status).toBe(200);
    const crossSite = hostReq(`${ADMIN_ORIGIN}/api/v1/admin/things`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
      },
      body: '{}',
    });
    expect((await h(crossSite)).status).toBe(403);
  });

  it('storefront mutations need Origin == APP_ORIGIN; the admin origin is rejected', async () => {
    const h = mk('/api/v1/things');
    expect((await h(post('/api/v1/things', {}))).status).toBe(200);
    const fromAdmin = hostReq(`${ORIGIN}/api/v1/things`, {
      method: 'POST',
      headers: { origin: ADMIN_ORIGIN, 'content-type': 'application/json' },
      body: '{}',
    });
    expect((await h(fromAdmin)).status).toBe(403);
    expect(originFor('/api/v1/things')).toBe(ORIGIN);
  });
});

describe('host gate reads the Host header, not request.url (Next 16 listen host)', () => {
  const mk = (route: string) => {
    const { deps } = makeDeps();
    return defineRoute({ route, auth: 'public', deps, handler: () => json({ ok: true }) });
  };
  const listen = (path: string, host: string) =>
    new Request(`http://localhost:3000${path}`, { headers: { host } });

  it('serves a storefront route when Host is the APP_ORIGIN host', async () => {
    const res = await mk('/api/v1/x')(listen('/api/v1/x', new URL(ORIGIN).host));
    expect(res.status).toBe(200);
  });

  it('serves an admin route when Host is the ADMIN_ORIGIN host', async () => {
    const res = await mk('/api/v1/admin/x')(listen('/api/v1/admin/x', new URL(ADMIN_ORIGIN).host));
    expect(res.status).toBe(200);
  });

  it('answers 404 when the Host header is unknown or missing, whatever the URL says', async () => {
    const h = mk('/api/v1/x');
    expect((await h(listen('/api/v1/x', 'evil.example'))).status).toBe(404);
    const noHost = hostReq(`${ORIGIN}/api/v1/x`);
    noHost.headers.delete('host');
    expect((await h(noHost)).status).toBe(404);
  });
});
