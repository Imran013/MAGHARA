import { afterEach, describe, expect, it, vi } from 'vitest';

const createDb = vi.fn();
vi.mock('@/server/config', () => ({ getConfig: () => ({ DATABASE_URL: 'pglite://memory' }) }));
vi.mock('@/db/driver', () => ({ createDb: (...a: unknown[]) => createDb(...a) }));
vi.mock('server-only', () => ({}));

describe('getDbHandle', () => {
  afterEach(async () => {
    const { closeDb } = await import('@/db/client');
    await closeDb();
    createDb.mockReset();
  });

  it('drops a rejected cached promise so the next call retries', async () => {
    const { getDbHandle } = await import('@/db/client');
    createDb.mockRejectedValueOnce(new Error('connect failed'));
    await expect(getDbHandle()).rejects.toThrow('connect failed');
    await Promise.resolve();
    const handle = { db: {}, close: vi.fn() };
    createDb.mockResolvedValueOnce(handle);
    await expect(getDbHandle()).resolves.toBe(handle);
    expect(createDb).toHaveBeenCalledTimes(2);
  });
});
