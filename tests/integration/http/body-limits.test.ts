import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { MAX_BODY_BYTES, MAX_JSON_DEPTH, defineRoute, json, queryArray } from '@/server/http';
import { makeDeps, ORIGIN, post, hostReq } from '../../helpers/http';

const Any = z.looseObject({});

function route(handler = vi.fn(() => json({ ok: true }))) {
  const t = makeDeps();
  const h = defineRoute({
    route: '/api/v1/things',
    auth: 'public',
    input: { body: Any },
    deps: t.deps,
    handler,
  });
  return { h, handler };
}

/** A streamed body of `total` bytes in 1 KB chunks; counts how many chunks were pulled. */
function stream(total: number): { body: ReadableStream<Uint8Array>; pulled: () => number } {
  let sent = 0;
  let pulls = 0;
  const chunk = new Uint8Array(1024).fill(0x20);
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls++;
      if (sent >= total) return controller.close();
      sent += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  return { body, pulled: () => pulls };
}

function streamed(body: ReadableStream<Uint8Array>, headers: Record<string, string> = {}): Request {
  return hostReq(`${ORIGIN}/api/v1/things`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    body,
    // @ts-expect-error duplex is required by undici for streamed request bodies
    duplex: 'half',
  });
}

describe('SEC-11 request limits (VC-M0-09)', () => {
  it('rejects a 65 KB JSON body with 413 before parsing', async () => {
    const { h, handler } = route();
    const res = await h(post('/api/v1/things', JSON.stringify({ a: 'x'.repeat(65 * 1024) })));
    expect(res.status).toBe(413);
    expect(handler).not.toHaveBeenCalled();
  });

  it('accepts a body just under the limit', async () => {
    const { h } = route();
    const res = await h(post('/api/v1/things', JSON.stringify({ a: 'x'.repeat(60 * 1024) })));
    expect(res.status).toBe(200);
  });

  it('aborts an oversize chunked body with no Content-Length, without reading it all', async () => {
    const { h, handler } = route();
    const s = stream(10 * 1024 * 1024);
    const res = await h(streamed(s.body));
    expect(res.status).toBe(413);
    expect(handler).not.toHaveBeenCalled();
    // stopped shortly after the 64 KB mark instead of draining 10 MB
    expect(s.pulled()).toBeLessThan(MAX_BODY_BYTES / 1024 + 10);
  });

  it('rejects when Content-Length lies (small header, big stream)', async () => {
    const { h } = route();
    const s = stream(200 * 1024);
    const res = await h(streamed(s.body, { 'content-length': '10' }));
    expect(res.status).toBe(413);
  });

  it.each(['abc', '-1', '1e3', '12.5', '10, 20', '99999999999999999999'])(
    'rejects Content-Length %j with 400',
    async (value) => {
      const { h } = route();
      const res = await h(post('/api/v1/things', '{}', { 'content-length': value }));
      expect(res.status).toBe(400);
    },
  );

  it('accepts nesting at the limit and rejects one level deeper (400)', async () => {
    const nest = (n: number) => '['.repeat(n) + ']'.repeat(n);
    const { h } = route(vi.fn(() => json({ ok: true })));
    const deepOk = await h(post('/api/v1/things', `{"a":${nest(MAX_JSON_DEPTH - 1)}}`));
    expect(deepOk.status).toBe(200);
    const tooDeep = await h(post('/api/v1/things', `{"a":${nest(MAX_JSON_DEPTH)}}`));
    expect(tooDeep.status).toBe(400);
    const flood = await h(post('/api/v1/things', nest(30_000)));
    expect(flood.status).toBe(400);
  });
});

describe('Content-Type with a body schema', () => {
  it('returns 415 on an exempt (webhook) route when the body is not JSON', async () => {
    const t = makeDeps();
    const h = defineRoute({
      route: '/api/v1/payments/webhooks/sandbox',
      auth: 'public',
      csrf: 'webhook',
      input: { body: Any },
      deps: t.deps,
      handler: () => json({ ok: true }),
    });
    const res = await h(
      hostReq(`${ORIGIN}/api/v1/payments/webhooks/sandbox`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: '{}',
      }),
    );
    expect(res.status).toBe(415);
    expect(((await res.json()) as { type: string }).type).toMatch(/unsupported-media-type$/);
  });

  it('accepts application/json with parameters, case-insensitively', async () => {
    const { h } = route();
    const res = await h(
      post('/api/v1/things', '{}', { 'content-type': 'Application/JSON; charset=utf-8' }),
    );
    expect(res.status).toBe(200);
  });
});

describe('repeated query keys', () => {
  function qroute() {
    const t = makeDeps();
    return defineRoute({
      route: '/api/v1/products',
      auth: 'public',
      input: {
        query: z.strictObject({
          limit: z.string().regex(/^\d+$/).optional(),
          tag: queryArray(z.string().max(20), 3).optional(),
        }),
      },
      deps: t.deps,
      handler: ({ query }) => json(query),
    });
  }
  const get = (qs: string) => hostReq(`${ORIGIN}/api/v1/products?${qs}`);

  it('does not let the last value win for a scalar param (422)', async () => {
    expect((await qroute()(get('limit=1&limit=2'))).status).toBe(422);
  });

  it('collects repeats for a declared array param, and wraps a single value', async () => {
    expect(await (await qroute()(get('tag=a&tag=b'))).json()).toEqual({ tag: ['a', 'b'] });
    expect(await (await qroute()(get('tag=a'))).json()).toEqual({ tag: ['a'] });
    expect((await qroute()(get('tag=a&tag=b&tag=c&tag=d'))).status).toBe(422);
  });

  it('treats a __proto__ query key as an unknown key', async () => {
    const res = await qroute()(get('__proto__=x'));
    expect(res.status).toBe(422);
    expect(({} as Record<string, unknown>)['x']).toBeUndefined();
  });
});
