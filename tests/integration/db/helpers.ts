import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { createDb, pgliteOptions, wrapPglite, type DbHandle } from '@/db/driver';
import { MIGRATIONS_DIR, runMigrations } from '@/db/migrate';

/**
 * Migrated-database template (vitest-pglite-testing): migrations run once per migration-set hash,
 * the data dir is dumped to a file in the OS temp dir, and every test file clones it in ~100 ms.
 * Real migrations are used, never `push` or hand-written schema.
 */
function templateKey(): string {
  const hash = createHash('sha256');
  for (const f of readdirSync(MIGRATIONS_DIR, { recursive: true }).map(String).sort()) {
    if (f.endsWith('.sql') || f.endsWith('_journal.json')) {
      hash.update(f).update(readFileSync(join(MIGRATIONS_DIR, f)));
    }
  }
  return hash.digest('hex').slice(0, 16);
}

async function templateBlob(): Promise<Blob> {
  const file = join(tmpdir(), `maghara-pglite-template-${templateKey()}.tar.gz`);
  if (!existsSync(file)) {
    const client = await PGlite.create(await pgliteOptions());
    const handle = wrapPglite(client);
    await runMigrations(handle);
    const dump = await client.dumpDataDir('gzip');
    const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(tmp, Buffer.from(await dump.arrayBuffer()));
    renameSync(tmp, file); // atomic: parallel workers never read a partial file
    await handle.close();
  }
  return new Blob([readFileSync(file)], { type: 'application/gzip' });
}

/** A fresh, fully migrated in-process database (PGlite). Close it in `afterAll`. */
export async function createMigratedDb(): Promise<DbHandle> {
  const client = await PGlite.create({
    loadDataDir: await templateBlob(),
    ...(await pgliteOptions()),
  });
  return wrapPglite(client);
}

/** A fresh, empty, unmigrated in-memory database. */
export function createEmptyDb(): Promise<DbHandle> {
  return createDb('pglite://memory');
}

/** Runs raw SQL on the (single) connection and returns rows. */
export async function sqlRows(
  handle: DbHandle,
  statement: string,
): Promise<Record<string, unknown>[]> {
  const conn = await handle.runner();
  try {
    return await conn.run(statement);
  } finally {
    await conn.release();
  }
}

/** Resolves to the SQLSTATE of a failing statement, or null if it succeeded. */
export async function sqlState(handle: DbHandle, statement: string): Promise<string | null> {
  try {
    await sqlRows(handle, statement);
    return null;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : 'unknown';
  }
}

/** Real PostgreSQL 18 URL for `npm run test:pg` (CI service container); never a non-test database. */
export function testDatabaseUrl(): string | undefined {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return undefined;
  const name = new URL(url).pathname.replace(/^\//, '');
  if (!name.endsWith('_test')) {
    throw new Error('TEST_DATABASE_URL must point at a database whose name ends with _test.');
  }
  return url;
}
