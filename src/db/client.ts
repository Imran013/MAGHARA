import 'server-only';
import { getConfig } from '@/server/config';
import { createDb, type Db, type DbHandle } from './driver';

export type { Db } from './driver';

const globalKey = Symbol.for('maghara.db');
type Holder = { [globalKey]?: Promise<DbHandle> };

/**
 * Process-wide singleton. Stored on globalThis so Next dev HMR does not create a new pool per reload.
 * `DATABASE_URL` decides the driver (postgres:// -> node-postgres, pglite:// -> PGlite).
 */
export function getDbHandle(): Promise<DbHandle> {
  const holder = globalThis as unknown as Holder;
  if (!holder[globalKey]) {
    const pending = createDb(getConfig().DATABASE_URL);
    holder[globalKey] = pending;
    // A rejected promise must not be cached forever: drop it so the next call retries.
    pending.catch(() => {
      if (holder[globalKey] === pending) delete holder[globalKey];
    });
  }
  return holder[globalKey];
}

export async function getDb(): Promise<Db> {
  return (await getDbHandle()).db;
}

/** Closes the singleton (SIGTERM handler, tests). */
export async function closeDb(): Promise<void> {
  const holder = globalThis as unknown as Holder;
  const pending = holder[globalKey];
  delete holder[globalKey];
  if (pending) await (await pending.catch(() => undefined))?.close();
}
