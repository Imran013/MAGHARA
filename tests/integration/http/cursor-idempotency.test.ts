import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { signCursor, verifyCursor } from '@/server/shared';
import { runIdempotent } from '@/server/idempotency';
import { createMigratedDb } from '../db/helpers';
import type { DbHandle } from '@/db/driver';

const KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 1);

describe('signed cursors', () => {
  it('round-trips any list of strings for the same scope', () => {
    fc.assert(
      fc.property(fc.array(fc.string(), { maxLength: 4 }), (values) => {
        expect(verifyCursor(KEY, 's', signCursor(KEY, 's', values))).toEqual(values);
      }),
      { numRuns: 200 },
    );
  });

  it('rejects another scope, another key, tampering and malformed text', () => {
    const cursor = signCursor(KEY, 'audit:a', ['2026-12-01 10:00:00+00', 'id']);
    expect(verifyCursor(KEY, 'audit:b', cursor)).toBeNull();
    expect(
      verifyCursor(
        Uint8Array.from({ length: 32 }, () => 9),
        'audit:a',
        cursor,
      ),
    ).toBeNull();
    const [payload, mac] = cursor.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify(['2099-01-01', 'id']), 'utf8').toString('base64url');
    expect(verifyCursor(KEY, 'audit:a', `${forged}.${mac}`)).toBeNull();
    expect(verifyCursor(KEY, 'audit:a', `${payload}.`)).toBeNull();
    for (const junk of ['', 'a', 'a.b.c', '.', '...'])
      expect(verifyCursor(KEY, 'audit:a', junk)).toBeNull();
  });
});

describe('runIdempotent', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createMigratedDb();
  });
  afterAll(async () => {
    await handle.close();
  });
  const now = new Date('2026-12-09T10:00:00Z');
  const base = { scope: 'staff:one', endpoint: 'POST /x', now };

  it('runs the work once per key, replays the stored response, and rejects a different body', async () => {
    const key = crypto.randomUUID();
    let runs = 0;
    const work = async () => {
      runs++;
      return { status: 201, body: { n: runs } };
    };
    const first = await runIdempotent(handle.db, { ...base, key, body: { a: 1, b: 2 }, work });
    const replay = await runIdempotent(handle.db, { ...base, key, body: { b: 2, a: 1 }, work });
    expect(first).toEqual({ replay: false, status: 201, body: { n: 1 } });
    expect(replay).toEqual({ replay: true, status: 201, body: { n: 1 } });
    expect(runs).toBe(1);
    await expect(
      runIdempotent(handle.db, { ...base, key, body: { a: 1, b: 3 }, work }),
    ).rejects.toMatchObject({ slug: 'idempotency-key-reused' });
    await expect(
      runIdempotent(handle.db, { ...base, endpoint: 'POST /y', key, body: { a: 1, b: 2 }, work }),
    ).rejects.toMatchObject({ slug: 'idempotency-key-reused' });
  });

  it('a failed run leaves no record, so a retry runs again; scopes are independent; expired keys are reusable', async () => {
    const key = crypto.randomUUID();
    await expect(
      runIdempotent(handle.db, {
        ...base,
        key,
        body: {},
        work: () => Promise.reject(new Error('boom')),
      }),
    ).rejects.toThrow('boom');
    const ok = await runIdempotent(handle.db, {
      ...base,
      key,
      body: {},
      work: async () => ({ status: 200, body: 'ok' }),
    });
    expect(ok.replay).toBe(false);
    const other = await runIdempotent(handle.db, {
      ...base,
      scope: 'staff:two',
      key,
      body: {},
      work: async () => ({ status: 200, body: 'two' }),
    });
    expect(other).toMatchObject({ replay: false, body: 'two' });
    const later = new Date(now.getTime() + 25 * 3600_000);
    const reused = await runIdempotent(handle.db, {
      ...base,
      now: later,
      key,
      body: { different: true },
      work: async () => ({ status: 200, body: 'fresh' }),
    });
    expect(reused).toMatchObject({ replay: false, body: 'fresh' });
  });
});
