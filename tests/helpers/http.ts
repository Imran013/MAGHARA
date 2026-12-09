import { Writable } from 'node:stream';
import type { Db } from '@/server/context';
import type { RouteDeps } from '@/server/http';
import { createLogger } from '@/server/http';

/** Test deps: captures pino JSON lines in memory. */
export const ORIGIN = 'https://magara.example';
export const ADMIN_ORIGIN = 'https://admin.magara.example';
/** Stand-in for `ctx.db`: route tests that do not touch the database never call into it. */
export const FAKE_DB = { __fake: 'db' } as unknown as Db;

export function makeDeps(
  extra: Partial<RouteDeps> = {},
  hmacKey?: Uint8Array,
): { deps: RouteDeps; lines: () => Record<string, unknown>[] } {
  const chunks: string[] = [];
  const sink = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(String(chunk));
      cb();
    },
  });
  return {
    deps: {
      origin: ORIGIN,
      adminOrigin: ADMIN_ORIGIN,
      db: async () => FAKE_DB,
      logger: createLogger('debug', sink, { hmacKey }),
      now: () => new Date('2026-12-08T10:00:00Z'),
      ...extra,
    },
    lines: () =>
      chunks
        .join('')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Record<string, unknown>),
  };
}

/** Origin that serves `path`: admin paths live on the admin host (ADR-016). */
export function originFor(path: string): string {
  return path === '/admin' ||
    path.startsWith('/admin/') ||
    path.startsWith('/api/v1/admin/') ||
    path === '/api/v1/admin'
    ? ADMIN_ORIGIN
    : ORIGIN;
}

export function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  const origin = originFor(path);
  return new Request(`${origin}${path}`, {
    method: 'POST',
    headers: {
      host: new URL(origin).host,
      origin,
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** `new Request` that also sends the `Host` header a real client would (the host gate reads it). */
export function hostReq(url: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  if (!headers.has('host')) headers.set('host', new URL(url).host);
  return new Request(url, { ...init, headers });
}
