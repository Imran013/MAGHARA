import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineRoute, json } from '@/server/http';
import { makeDeps, ORIGIN, post, hostReq } from '../../helpers/http';

const Body = z.strictObject({ name: z.string().max(10) });

function build(options: { csrf?: 'enforce' | 'webhook'; allowMultipart?: boolean } = {}) {
  const t = makeDeps();
  const handler = vi.fn(() => json({ ok: true }, { status: 201 }));
  const h = defineRoute({
    route: '/api/v1/things',
    auth: 'public',
    input: { body: Body },
    deps: t.deps,
    handler,
    ...options,
  });
  return { h, handler, ...t };
}

async function problemType(res: Response): Promise<string> {
  return ((await res.json()) as { type: string }).type;
}

describe('SEC-09 CSRF guard (VC-M0-07)', () => {
  const body = { name: 'a' };

  it('(h) accepts a same-origin JSON request', async () => {
    const { h, handler } = build();
    expect((await h(post('/api/v1/things', body))).status).toBe(201);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['(a) no Origin header', { origin: '' }],
    ['(b) foreign Origin', { origin: 'https://evil.example' }],
    ['(c) Origin: null', { origin: 'null' }],
    ['origin differing only by port', { origin: `${ORIGIN}:8443` }],
    ['origin with trailing slash', { origin: `${ORIGIN}/` }],
    ['(g) Sec-Fetch-Site cross-site with correct Origin', { 'sec-fetch-site': 'cross-site' }],
    ['Sec-Fetch-Site same-site', { 'sec-fetch-site': 'same-site' }],
    ['Sec-Fetch-Site none', { 'sec-fetch-site': 'none' }],
    ['(d) text/plain', { 'content-type': 'text/plain' }],
    ['(e) form-urlencoded', { 'content-type': 'application/x-www-form-urlencoded' }],
    ['(f) multipart on a non-upload route', { 'content-type': 'multipart/form-data; boundary=x' }],
  ])('rejects %s with 403 csrf-rejected and never runs the handler', async (_name, headers) => {
    const { h, handler } = build();
    const req = post('/api/v1/things', body, headers);
    if ('origin' in headers && headers.origin === '') req.headers.delete('origin');
    const res = await h(req);
    expect(res.status).toBe(403);
    expect(await problemType(res)).toMatch(/\/problems\/csrf-rejected$/);
    expect(handler).not.toHaveBeenCalled();
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('guards %s', async (method) => {
    const { h, handler } = build();
    const res = await h(
      hostReq(`${ORIGIN}/api/v1/things`, {
        method,
        headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
        body: '{"name":"a"}',
      }),
    );
    expect(res.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('rejects before the body is read: a malformed body from a foreign origin is 403, not 400', async () => {
    const { h } = build();
    const res = await h(post('/api/v1/things', '{nope', { origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
  });

  it('allows multipart only on routes declared as upload routes', async () => {
    const t = makeDeps();
    const handler = vi.fn(() => json({ ok: true }));
    const h = defineRoute({
      route: '/api/v1/admin/media',
      auth: 'public',
      allowMultipart: true,
      deps: t.deps,
      handler,
    });
    const ok = await h(
      post('/api/v1/admin/media', 'x', { 'content-type': 'multipart/form-data; boundary=x' }),
    );
    expect(ok.status).toBe(200);
    const bad = await h(post('/api/v1/admin/media', 'x', { 'content-type': 'text/plain' }));
    expect(bad.status).toBe(403);
  });

  it('allows a bodiless POST with no Content-Type (e.g. logout) but not one with a body', async () => {
    const t = makeDeps();
    const h = defineRoute({
      route: '/api/v1/auth/logout',
      auth: 'public',
      deps: t.deps,
      handler: () => json({ ok: true }),
    });
    const bare = hostReq(`${ORIGIN}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { origin: ORIGIN },
    });
    expect((await h(bare)).status).toBe(200);
    const withBody = hostReq(`${ORIGIN}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-length': '5' },
      body: 'hello',
    });
    withBody.headers.delete('content-type');
    expect((await h(withBody)).status).toBe(403);
  });

  it('does not guard safe methods', async () => {
    const t = makeDeps();
    const h = defineRoute({
      route: '/api/v1/things',
      auth: 'public',
      deps: t.deps,
      handler: () => json({ ok: true }),
    });
    expect((await h(hostReq(`${ORIGIN}/api/v1/things`))).status).toBe(200);
  });

  it('exempts only webhook routes, and only under the webhook prefix', async () => {
    const t = makeDeps();
    const h = defineRoute({
      route: '/api/v1/payments/webhooks/sandbox',
      auth: 'public',
      csrf: 'webhook',
      deps: t.deps,
      handler: () => json({ ok: true }),
    });
    const res = await h(
      hostReq(`${ORIGIN}/api/v1/payments/webhooks/sandbox`, {
        method: 'POST',
        body: 'raw',
      }),
    );
    expect(res.status).toBe(200);
    expect(() =>
      defineRoute({ route: '/api/v1/cart/lines', auth: 'public', csrf: 'webhook', handler: json }),
    ).toThrow(/webhook/);
  });

  it('logs a security event for a rejection without the offending values', async () => {
    const { h, lines } = build();
    await h(post('/api/v1/things', { name: 'a' }, { origin: 'https://evil.example' }));
    const line = lines().find((l) => l['event'] === 'security.csrf_rejected');
    expect(line).toBeDefined();
    expect(JSON.stringify(lines())).not.toContain('evil.example');
  });
});

describe('SEC-10 no CORS (VC-M0-08)', () => {
  it('answers a cross-origin preflight without any Access-Control-Allow-* header', async () => {
    const t = makeDeps();
    const h = defineRoute({
      route: '/api/v1/things',
      auth: 'public',
      deps: t.deps,
      handler: () => new Response(null, { status: 204 }),
    });
    const res = await h(
      hostReq(`${ORIGIN}/api/v1/things`, {
        method: 'OPTIONS',
        headers: {
          origin: 'https://evil.example',
          'access-control-request-method': 'POST',
        },
      }),
    );
    expect([...res.headers.keys()].filter((k) => k.startsWith('access-control-'))).toEqual([]);
  });

  it('strips CORS headers a handler sets by mistake', async () => {
    const t = makeDeps();
    const h = defineRoute({
      route: '/api/v1/things',
      auth: 'public',
      deps: t.deps,
      handler: () =>
        json(
          { ok: true },
          {
            headers: {
              'access-control-allow-origin': '*',
              'Access-Control-Allow-Credentials': 'true',
            },
          },
        ),
    });
    const res = await h(hostReq(`${ORIGIN}/api/v1/things`, { headers: { origin: 'https://x' } }));
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
  });
});
