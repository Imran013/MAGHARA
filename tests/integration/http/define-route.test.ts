import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from '@/server/shared/errors';
import { defineRoute, json } from '@/server/http';
import { makeDeps, post, hostReq } from '../../helpers/http';

const Body = z.strictObject({ name: z.string().trim().min(1).max(10), qty: z.int().min(1).max(5) });

function route(handler?: Parameters<typeof defineRoute>[0]['handler']) {
  const t = makeDeps();
  const h = defineRoute({
    route: '/api/v1/things',
    auth: 'public',
    input: { body: Body },
    deps: t.deps,
    handler:
      handler ??
      (({ body }) => json({ ok: true, name: (body as { name: string }).name }, { status: 201 })),
  });
  return { h, ...t };
}

describe('defineRoute', () => {
  it('passes validated input and sets request id + private no-store', async () => {
    const { h } = route();
    const res = await h(
      post('/api/v1/things', { name: ' ab ', qty: 2 }, { 'x-request-id': 'req-12345678' }),
    );
    expect(res.status).toBe(201);
    expect(res.headers.get('x-request-id')).toBe('req-12345678');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ ok: true, name: 'ab' });
  });

  it('generates a request id when inbound one is missing or malformed', async () => {
    const { h } = route();
    const res = await h(
      post('/api/v1/things', { name: 'a', qty: 1 }, { 'x-request-id': 'bad id\twith spaces' }),
    );
    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns 422 problem+json with pointer/code/message and requestId', async () => {
    const { h } = route();
    const res = await h(
      post('/api/v1/things', { name: '', qty: 9, extra: 1 }, { 'x-request-id': 'req-abcdefgh' }),
    );
    expect(res.status).toBe(422);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    const p = (await res.json()) as Record<string, unknown> & {
      errors: { pointer: string; code: string; message: string }[];
    };
    expect(p).toMatchObject({
      type: 'https://magara.example/problems/validation',
      status: 422,
      instance: '/api/v1/things',
      requestId: 'req-abcdefgh',
    });
    expect(p.errors.map((e) => e.pointer).sort()).toEqual(['/body', '/body/name', '/body/qty']);
    expect(
      p.errors.every((e) => e.code && e.message && !/Too (big|small)|Invalid/.test(e.message)),
    ).toBe(true);
    expect(JSON.stringify(p)).not.toContain('"extra"');
  });

  it('returns 400 malformed-request for invalid JSON', async () => {
    const { h } = route();
    const res = await h(post('/api/v1/things', '{nope'));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { type: string }).type).toMatch(/\/problems\/malformed-request$/);
  });

  it('returns 413 when the body exceeds 64 KB', async () => {
    const { h } = route();
    const res = await h(
      post('/api/v1/things', JSON.stringify({ name: 'x'.repeat(70_000), qty: 1 })),
    );
    expect(res.status).toBe(413);
  });

  it('maps AppError to its problem type', async () => {
    const { h } = route(() => {
      throw new AppError('not-found', 'No such thing.');
    });
    const res = await h(post('/api/v1/things', { name: 'a', qty: 1 }));
    expect(res.status).toBe(404);
    expect(((await res.json()) as { detail: string }).detail).toBe('No such thing.');
  });

  it('returns 500 without internal detail and logs the error server-side', async () => {
    const { h, lines } = route(() => {
      throw new Error('connection to db-internal-host failed: password=hunter2');
    });
    const res = await h(post('/api/v1/things', { name: 'a', qty: 1 }));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('db-internal-host');
    expect(text).not.toContain('hunter2');
    expect(JSON.parse(text)).toMatchObject({ status: 500, requestId: expect.any(String) });
    expect(lines().some((l) => l['level'] === 50)).toBe(true);
  });

  it('logs request id, route, status and latency', async () => {
    const { h, lines } = route();
    await h(
      post(
        '/api/v1/things',
        { name: 'a', qty: 1 },
        {
          'x-request-id': 'req-logged-1',
          traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
        },
      ),
    );
    const done = lines().find((l) => l['msg'] === 'request completed');
    expect(done).toMatchObject({
      requestId: 'req-logged-1',
      route: '/api/v1/things',
      status: 201,
      traceId: '0af7651916cd43dd8448eb211c80319c',
    });
    expect(typeof done?.['durationMs']).toBe('number');
  });

  it('validates query and params from the route context', async () => {
    const t = makeDeps();
    const h = defineRoute({
      route: '/api/v1/things/{slug}',
      auth: 'public',
      input: {
        query: z.strictObject({ limit: z.string().regex(/^\d+$/).optional() }),
        params: z.strictObject({ slug: z.string().max(20) }),
      },
      deps: t.deps,
      handler: ({ params }) => json({ slug: params.slug }),
    });
    const ok = await h(hostReq('https://magara.example/api/v1/things/abc?limit=5'), {
      params: Promise.resolve({ slug: 'abc' }),
    });
    expect(await ok.json()).toEqual({ slug: 'abc' });
    const bad = await h(hostReq('https://magara.example/api/v1/things/abc?limit=x'), {
      params: Promise.resolve({ slug: 'abc' }),
    });
    expect(bad.status).toBe(422);
  });
});
