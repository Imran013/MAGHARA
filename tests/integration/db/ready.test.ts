import { describe, expect, it } from 'vitest';
import type { Db } from '@/db/driver';
import { checkReadiness } from '@/db/ready';

/** Fake Db: the n-th transaction() call runs behaviour[n]. */
function fakeDb(...behaviour: (() => Promise<unknown>)[]): Db {
  let n = 0;
  return {
    transaction: async () => behaviour[Math.min(n++, behaviour.length - 1)]!(),
  } as unknown as Db;
}
const ok = () => Promise.resolve({ rows: [{ created_at: '1' }] });
const never = () => new Promise<never>(() => undefined);
const fail =
  (code: string, wrap = false) =>
  () =>
    Promise.reject(
      wrap ? new Error('wrapped', { cause: { code } }) : Object.assign(new Error('x'), { code }),
    );

describe('checkReadiness', () => {
  const expected = [{ when: 1 }];
  it('is ready when all migrations are recorded', async () => {
    expect(await checkReadiness(fakeDb(ok), { expected })).toEqual({ ready: true });
  });
  it('bounds a hung first probe', async () => {
    const r = await checkReadiness(fakeDb(never), { expected, timeoutMs: 30 });
    expect(r).toEqual({ ready: false, reason: 'database_unreachable' });
  });
  it('bounds a hung second probe (pool-exhausted wait)', async () => {
    const r = await checkReadiness(fakeDb(ok, never), { expected, timeoutMs: 30 });
    expect(r).toEqual({ ready: false, reason: 'database_unreachable' });
  });
  it('maps only 42P01 (also when wrapped) to migrations_behind', async () => {
    for (const wrap of [false, true]) {
      expect(await checkReadiness(fakeDb(ok, fail('42P01', wrap)), { expected })).toEqual({
        ready: false,
        reason: 'migrations_behind',
      });
    }
  });
  it('maps other errors on the migrations probe to database_unreachable', async () => {
    for (const code of ['57014', '53300', '08006']) {
      expect(await checkReadiness(fakeDb(ok, fail(code)), { expected })).toEqual({
        ready: false,
        reason: 'database_unreachable',
      });
    }
  });
  it('reports migrations_behind when a migration is missing', async () => {
    expect(await checkReadiness(fakeDb(ok), { expected: [{ when: 2 }] })).toEqual({
      ready: false,
      reason: 'migrations_behind',
    });
  });
});
