import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DbHandle, SqlRunner } from './driver';

/**
 * Project migration runner (migrations.md section 1). Replaces drizzle's migrator because we need
 * `-- no-transaction` files, session timeouts, an advisory lock and a role guard.
 * Tracking table `drizzle.__drizzle_migrations (id, hash, created_at)` keeps drizzle's own format.
 */
export const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));
const BREAKPOINT = '--> statement-breakpoint';
const ADVISORY_LOCK_KEY = 727274; // arbitrary constant, "MG"-ish, shared by all migrate runs
const FORBIDDEN_ROLES = new Set(['mg_app', 'mg_readonly']);

export interface JournalEntry {
  readonly idx: number;
  readonly when: number;
  readonly tag: string;
}

export interface Migration extends JournalEntry {
  readonly hash: string;
  readonly statements: readonly string[];
  readonly transactional: boolean;
}

export function readJournal(dir: string = MIGRATIONS_DIR): JournalEntry[] {
  const raw = JSON.parse(readFileSync(`${dir}meta/_journal.json`, 'utf8')) as {
    entries: JournalEntry[];
  };
  return raw.entries.map(({ idx, when, tag }) => ({ idx, when, tag }));
}

const stripComments = (s: string) =>
  s
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .trim();

export function loadMigrations(dir: string = MIGRATIONS_DIR): Migration[] {
  return readJournal(dir).map((entry) => {
    const sql = readFileSync(`${dir}${entry.tag}.sql`, 'utf8');
    return {
      ...entry,
      hash: createHash('sha256').update(sql).digest('hex'),
      statements: sql
        .split(BREAKPOINT)
        .map((s) => s.trim())
        .filter((s) => stripComments(s) !== ''),
      transactional: !/^--\s*no-transaction\s*$/m.test(sql),
    };
  });
}

export interface MigrateOptions {
  readonly dir?: string;
  /** When set, current_user and session_user must both equal this role (e.g. `mg_owner`). */
  readonly ownerRole?: string;
  readonly log?: (line: string) => void;
}

export interface MigrateResult {
  readonly applied: readonly string[];
  readonly alreadyApplied: number;
}

/** Plain CREATE INDEX on PGlite: single connection, no concurrency to protect (migrations.md 1.9). */
export const forPglite = (sql: string) =>
  sql.replace(/\b(CREATE\s+(?:UNIQUE\s+)?INDEX|DROP\s+INDEX)\s+CONCURRENTLY\b/gi, '$1');

/**
 * No-transaction files can be left half-applied after a crash and are then re-run, so every
 * statement must be idempotent (migrations.md section 1.9). Returns the offending statements.
 */
export function nonIdempotentStatements(migration: Migration): string[] {
  if (migration.transactional) return [];
  return migration.statements.filter((statement) => {
    const s = stripComments(statement);
    if (/^(VACUUM|ANALYZE|REINDEX)\b/i.test(s)) return false;
    if (/^(CREATE|ALTER\s+\w+\s+\S+\s+ADD\s+VALUE)\b/i.test(s))
      return !/\bIF\s+NOT\s+EXISTS\b/i.test(s);
    if (/^DROP\b/i.test(s)) return !/\bIF\s+EXISTS\b/i.test(s);
    return true;
  });
}

async function guardRole(runner: SqlRunner, ownerRole?: string): Promise<void> {
  const [row] = await runner.run('SELECT current_user AS u, session_user AS s');
  const users = [String(row?.u ?? ''), String(row?.s ?? '')];
  for (const user of users) {
    if (FORBIDDEN_ROLES.has(user)) {
      throw new Error(`Refusing to migrate as role "${user}"; use the owner role (mg_owner).`);
    }
    if (ownerRole !== undefined && user !== ownerRole) {
      throw new Error(`Refusing to migrate as role "${user}"; expected "${ownerRole}".`);
    }
  }
}

export async function runMigrations(
  handle: DbHandle,
  options: MigrateOptions = {},
): Promise<MigrateResult> {
  const log = options.log ?? (() => undefined);
  const migrations = loadMigrations(options.dir);
  const conn = await handle.runner();
  const exec = (sql: string) => conn.run(handle.kind === 'pglite' ? forPglite(sql) : sql);
  let timeoutChanged = false;
  let locked = false;
  try {
    await guardRole(conn, options.ownerRole);
    // The pool's 15 s statement_timeout must not apply: waiting for the advisory lock can take
    // as long as another migrator runs. Reset in finally so the pooled connection is clean.
    await conn.run('SET statement_timeout = 0');
    timeoutChanged = true;
    await conn.run('SELECT pg_advisory_lock(' + ADVISORY_LOCK_KEY + ')');
    locked = true;
    await conn.run("SET statement_timeout = '30min'"); // bounded again once the lock is ours
    await conn.run('CREATE SCHEMA IF NOT EXISTS drizzle');
    await conn.run(
      'CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint)',
    );
    await conn.run(
      "DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mg_app') THEN " +
        "EXECUTE 'GRANT USAGE ON SCHEMA drizzle TO mg_app'; " +
        "EXECUTE 'GRANT SELECT ON drizzle.__drizzle_migrations TO mg_app'; END IF; END $$",
    );

    const rows = await conn.run(
      'SELECT hash, created_at::text AS created_at FROM drizzle.__drizzle_migrations ORDER BY created_at',
    );
    const byWhen = new Map(migrations.map((m) => [m.when, m]));
    for (const row of rows) {
      const known = byWhen.get(Number(row.created_at));
      if (!known) throw new Error(`Database has an applied migration unknown to this build.`);
      if (known.hash !== row.hash) {
        throw new Error(
          `Applied migration ${known.tag} was modified. Add a new migration instead.`,
        );
      }
    }
    const done = new Set(rows.map((r) => Number(r.created_at)));
    const applied: string[] = [];

    for (const m of migrations) {
      if (done.has(m.when)) continue;
      log(`applying ${m.tag}${m.transactional ? '' : ' (no-transaction)'}`);
      const record = `INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('${m.hash}', ${m.when})`;
      if (m.transactional) {
        await conn.run('BEGIN');
        try {
          await conn.run("SET LOCAL lock_timeout = '5s'");
          await conn.run("SET LOCAL statement_timeout = '15min'");
          for (const statement of m.statements) await exec(statement);
          await conn.run(record);
          await conn.run('COMMIT');
        } catch (error) {
          await conn.run('ROLLBACK').catch(() => undefined);
          throw error;
        }
      } else {
        await conn.run("SET lock_timeout = '5s'");
        try {
          for (const statement of m.statements) await exec(statement);
        } finally {
          await conn.run('RESET lock_timeout').catch(() => undefined);
        }
        await conn.run(record);
      }
      applied.push(m.tag);
    }
    return { applied, alreadyApplied: done.size };
  } finally {
    // Cleanup errors must never mask the original migration error.
    let discard = false;
    if (locked) {
      try {
        await conn.run('SELECT pg_advisory_unlock(' + ADVISORY_LOCK_KEY + ')');
      } catch {
        discard = true; // destroy the connection so the session lock cannot leak into the pool
        log('warning: advisory unlock failed; discarding the connection');
      }
    }
    if (timeoutChanged) {
      try {
        await conn.run('RESET statement_timeout');
      } catch {
        /* connection is broken; release below discards it */
      }
    }
    try {
      await conn.release(discard);
    } catch {
      /* ignore: see above */
    }
  }
}
