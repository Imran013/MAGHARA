import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createReadyHandler } from '@/app/api/health/ready/handler';
import type { DbHandle } from '@/db/driver';
import { checkReadiness } from '@/db/ready';
import { createEmptyDb, createMigratedDb } from '../db/helpers';
import { makeDeps } from '../../helpers/http';

const req = () =>
  new Request('https://magara.example/api/health/ready', {
    headers: { 'x-request-id': 'probe-ready-1' },
  });

let migrated: DbHandle;
let empty: DbHandle;
beforeAll(async () => {
  migrated = await createMigratedDb();
  empty = await createEmptyDb();
});
afterAll(async () => {
  await Promise.all([migrated.close(), empty.close()]);
});

describe('GET /api/health/ready', () => {
  it('returns 200 when the database is reachable and migrations are at head', async () => {
    const { deps } = makeDeps();
    const GET = createReadyHandler(() => checkReadiness(migrated.db), deps);
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get('x-request-id')).toBe('probe-ready-1');
    expect(await res.json()).toEqual({ status: 'ready' });
  });

  it('returns 503 problem+json when the database was never migrated', async () => {
    const { deps, lines } = makeDeps();
    const GET = createReadyHandler(() => checkReadiness(empty.db), deps);
    const res = await GET(req());
    expect(res.status).toBe(503);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      status: 503,
      title: 'Service unavailable',
      requestId: 'probe-ready-1',
    });
    expect(res.headers.get('retry-after')).toBe('5');
    expect(body['type']).toBe('https://magara.example/problems/service-unavailable');
    expect(JSON.stringify(body)).not.toMatch(/migrat|drizzle|database/i);
    expect(lines().some((l) => l.reason === 'migrations_behind')).toBe(true);
  });

  it('returns 503 when the build expects a migration the database lacks', async () => {
    const { deps } = makeDeps();
    const GET = createReadyHandler(
      () => checkReadiness(migrated.db, { expected: [{ when: Number.MAX_SAFE_INTEGER }] }),
      deps,
    );
    expect((await GET(req())).status).toBe(503);
  });

  it('returns 503 when the database is unreachable (closed) or the check throws', async () => {
    const dead = await createEmptyDb();
    await dead.close();
    const { deps } = makeDeps();
    const closed = await createReadyHandler(() => checkReadiness(dead.db), deps)(req());
    expect(closed.status).toBe(503);
    const thrown = await createReadyHandler(() => Promise.reject(new Error('boom')), deps)(req());
    expect(thrown.status).toBe(503);
  });
});
