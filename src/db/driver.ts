import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import * as schema from './schema';

/** Same Drizzle type for node-postgres and PGlite. Pass `tx` and `db` through the same alias. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type DbTarget =
  | { readonly kind: 'pg'; readonly url: string }
  | { readonly kind: 'pglite'; readonly dataDir: string | undefined };

/** Minimal driver-neutral SQL runner used by the migrator and health checks (simple protocol). */
export interface SqlRunner {
  /** Runs one statement string, returns rows. No bind parameters (DDL and constants only). */
  run(sql: string): Promise<Record<string, unknown>[]>;
}

export interface DbHandle {
  readonly kind: DbTarget['kind'];
  readonly db: Db;
  /** Dedicated single-connection runner (for transactions in the migrator). */
  runner(): Promise<SqlRunner & { release(discard?: boolean): Promise<void> }>;
  close(): Promise<void>;
}

export interface CreateDbOptions {
  /** Pool size for node-postgres. Ignored for PGlite. */
  readonly poolMax?: number;
}

/** `postgres://` or `postgresql://` -> node-postgres; `pglite://memory` or `pglite://<dir>` -> PGlite. */
export function parseDatabaseUrl(url: string): DbTarget {
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) return { kind: 'pg', url };
  if (url.startsWith('pglite://')) {
    const rest = url.slice('pglite://'.length);
    if (rest === '' || rest === 'memory') return { kind: 'pglite', dataDir: undefined };
    return { kind: 'pglite', dataDir: rest };
  }
  // Never echo the URL: it may contain credentials.
  throw new Error('DATABASE_URL must start with postgres://, postgresql:// or pglite://');
}

/** Options for a PGlite instance; extensions are registered up front (citext, pg_trgm). */
export async function pgliteOptions() {
  const [{ pg_trgm }, { citext }] = await Promise.all([
    import('@electric-sql/pglite/contrib/pg_trgm'),
    import('@electric-sql/pglite/contrib/citext'),
  ]);
  return { extensions: { pg_trgm, citext } };
}

/** Wraps an existing PGlite instance (used by tests that clone a migrated template). */
export function wrapPglite(client: PGlite): DbHandle {
  const db = drizzlePglite({ client, schema, casing: 'snake_case' }) as unknown as Db;
  const run = async (sql: string) => {
    const [result] = await client.exec(sql);
    return (result?.rows ?? []) as Record<string, unknown>[];
  };
  return {
    kind: 'pglite',
    db,
    // PGlite is single-connection: the runner is the instance itself.
    runner: async () => ({ run, release: async () => undefined }),
    close: () => client.close(),
  };
}

export async function createDb(url: string, options: CreateDbOptions = {}): Promise<DbHandle> {
  const target = parseDatabaseUrl(url);
  if (target.kind === 'pglite') {
    const { PGlite } = await import('@electric-sql/pglite');
    const opts = await pgliteOptions();
    const client = await PGlite.create({
      ...(target.dataDir ? { dataDir: target.dataDir } : {}),
      ...opts,
    });
    return wrapPglite(client);
  }
  const pool = new Pool({
    connectionString: target.url,
    max: options.poolMax ?? 10,
    // Server-side guards in addition to the role-level ALTER ROLE settings (schema.md section 15).
    statement_timeout: 15_000,
    idle_in_transaction_session_timeout: 15_000,
  });
  const db = drizzlePg({ client: pool, schema, casing: 'snake_case' }) as unknown as Db;
  return {
    kind: 'pg',
    db,
    runner: async () => {
      const client = await pool.connect();
      return {
        run: async (sql: string) => {
          const result = await client.query(sql);
          // Simple protocol with several statements returns an array of results.
          const last = Array.isArray(result) ? result[result.length - 1] : result;
          return (last?.rows ?? []) as Record<string, unknown>[];
        },
        release: async (discard?: boolean) => client.release(discard === true),
      };
    },
    close: () => pool.end(),
  };
}
