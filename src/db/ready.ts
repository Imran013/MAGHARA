import { sql } from 'drizzle-orm';
import type { Db } from './driver';
import { MIGRATION_MANIFEST } from './manifest';

const ms2 = (t: number) => Math.max(1, Math.floor(t));

export type Readiness =
  | { readonly ready: true }
  | { readonly ready: false; readonly reason: 'database_unreachable' | 'migrations_behind' };

const sqlStateOf = (error: unknown): string | undefined => {
  for (let e: unknown = error, depth = 0; e && depth < 4; depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
};

/**
 * Runs one probe in a transaction with a server-side statement_timeout (the server cancels the
 * query, so a timed-out check never leaves a running query holding a pool connection) and a JS
 * race, so a pool-exhausted wait for a connection is bounded as well.
 * set_config(..., true) is SET LOCAL with a bound value.
 */
async function bounded<T>(
  db: Db,
  timeoutMs: number,
  probe: (tx: Parameters<Parameters<Db['transaction']>[0]>[0]) => Promise<T>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const query = db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT set_config('statement_timeout', ${String(ms2(timeoutMs))}, true)`,
      );
      return probe(tx);
    });
    query.catch(() => undefined); // the race below reports the failure; avoid unhandled rejection
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    });
    return await Promise.race([query, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Ready when the database answers and every migration of this build is recorded.
 * A database that is ahead of the build (rolling deploy) is still ready.
 * Only SQLSTATE 42P01 (tracking table missing: never migrated) is `migrations_behind`; any other
 * failure, including a timeout, is `database_unreachable`.
 */
export async function checkReadiness(
  db: Db,
  options: { expected?: readonly { readonly when: number }[]; timeoutMs?: number } = {},
): Promise<Readiness> {
  const expected = options.expected ?? MIGRATION_MANIFEST;
  const timeoutMs = options.timeoutMs ?? 2000;
  try {
    await bounded(db, timeoutMs, (tx) => tx.execute(sql`SELECT 1 AS ok`));
  } catch {
    return { ready: false, reason: 'database_unreachable' };
  }
  try {
    const result = await bounded(db, timeoutMs, (tx) =>
      tx.execute(sql`SELECT created_at::text AS created_at FROM drizzle.__drizzle_migrations`),
    );
    const applied = new Set(
      (result as unknown as { rows: { created_at: string }[] }).rows.map((r) =>
        Number(r.created_at),
      ),
    );
    return expected.every((m) => applied.has(m.when))
      ? { ready: true }
      : { ready: false, reason: 'migrations_behind' };
  } catch (error) {
    return {
      ready: false,
      reason: sqlStateOf(error) === '42P01' ? 'migrations_behind' : 'database_unreachable',
    };
  }
}
