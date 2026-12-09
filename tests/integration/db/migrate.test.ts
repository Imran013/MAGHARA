import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import {
  MIGRATIONS_DIR,
  forPglite,
  loadMigrations,
  nonIdempotentStatements,
  runMigrations,
} from '@/db/migrate';
import { MIGRATION_MANIFEST } from '@/db/manifest';
import { createEmptyDb, sqlRows, sqlState } from './helpers';

const open: DbHandle[] = [];
async function fresh(): Promise<DbHandle> {
  const h = await createEmptyDb();
  open.push(h);
  return h;
}
afterEach(async () => {
  await Promise.all(open.splice(0).map((h) => h.close()));
});

/** Copy of the real migrations that tests may extend or tamper with. */
function copyMigrations(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mg-migrations-'));
  cpSync(MIGRATIONS_DIR, dir, { recursive: true });
  return `${dir}/`;
}

function addMigration(dir: string, tag: string, sql: string, when: number): void {
  writeFileSync(`${dir}${tag}.sql`, sql);
  const journalPath = `${dir}meta/_journal.json`;
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
    entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[];
  };
  journal.entries.push({
    idx: journal.entries.length,
    version: '7',
    when,
    tag,
    breakpoints: true,
  });
  writeFileSync(journalPath, JSON.stringify(journal));
}

describe('runMigrations', () => {
  it('migrates an empty database to head, then a second run is a no-op', async () => {
    const h = await fresh();
    const first = await runMigrations(h);
    expect(first.applied).toEqual(MIGRATION_MANIFEST.map((m) => m.tag));
    expect(first.alreadyApplied).toBe(0);

    const second = await runMigrations(h);
    expect(second.applied).toEqual([]);
    expect(second.alreadyApplied).toBe(MIGRATION_MANIFEST.length);

    const rows = await sqlRows(h, 'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations');
    expect(rows[0]?.n).toBe(MIGRATION_MANIFEST.length);
  });

  it('refuses to run as the application role', async () => {
    const h = await fresh();
    await sqlRows(h, 'CREATE ROLE mg_app');
    await sqlRows(h, 'SET ROLE mg_app');
    await expect(runMigrations(h)).rejects.toThrow(/Refusing to migrate as role "mg_app"/);
  });

  it('refuses when an applied migration file was modified', async () => {
    const h = await fresh();
    const dir = copyMigrations();
    await runMigrations(h, { dir });
    const first = loadMigrations(dir)[0]!;
    writeFileSync(
      `${dir}${first.tag}.sql`,
      `${readFileSync(`${dir}${first.tag}.sql`, 'utf8')}\n-- x`,
    );
    await expect(runMigrations(h, { dir })).rejects.toThrow(/was modified/);
  });

  it('runs "-- no-transaction" files outside a transaction (VACUUM would fail inside one)', async () => {
    const h = await fresh();
    const dir = copyMigrations();
    addMigration(
      dir,
      '9001_test_no_tx',
      '-- no-transaction\nCREATE TABLE nt_probe (id int);\n--> statement-breakpoint\nCREATE INDEX CONCURRENTLY nt_probe_idx ON nt_probe (id);\n--> statement-breakpoint\nVACUUM nt_probe;\n',
      Date.now() + 10_000,
    );
    const result = await runMigrations(h, { dir });
    expect(result.applied).toContain('9001_test_no_tx');
    const idx = await sqlRows(h, "SELECT 1 FROM pg_indexes WHERE indexname = 'nt_probe_idx'");
    expect(idx).toHaveLength(1);
  });

  it('rolls a failing transactional migration back and does not record it', async () => {
    const h = await fresh();
    const dir = copyMigrations();
    await runMigrations(h, { dir });
    addMigration(
      dir,
      '9002_test_broken',
      'CREATE TABLE half_done (id int);\n--> statement-breakpoint\nSELECT * FROM does_not_exist;\n',
      Date.now() + 20_000,
    );
    await expect(runMigrations(h, { dir })).rejects.toThrow();
    expect(await sqlState(h, 'SELECT 1 FROM half_done')).toBe('42P01');
    const rows = await sqlRows(h, 'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations');
    expect(rows[0]?.n).toBe(MIGRATION_MANIFEST.length);
  });

  it('forPglite strips CONCURRENTLY only from index DDL, not from data or identifiers', () => {
    expect(forPglite('CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS i ON t (a)')).toBe(
      'CREATE UNIQUE INDEX IF NOT EXISTS i ON t (a)',
    );
    expect(forPglite('DROP INDEX CONCURRENTLY IF EXISTS i')).toBe('DROP INDEX IF EXISTS i');
    const keep = "INSERT INTO t (note) VALUES ('use CONCURRENTLY here')";
    expect(forPglite(keep)).toBe(keep);
  });

  it('flags non-idempotent statements in no-transaction migrations only', () => {
    const mk = (transactional: boolean, statements: string[]) => ({
      idx: 0,
      when: 1,
      tag: 'x',
      hash: 'h',
      transactional,
      statements,
    });
    expect(nonIdempotentStatements(mk(true, ['CREATE TABLE t (id int)']))).toEqual([]);
    expect(
      nonIdempotentStatements(
        mk(false, [
          'CREATE INDEX CONCURRENTLY IF NOT EXISTS i ON t (a)',
          'DROP INDEX CONCURRENTLY IF EXISTS j',
          'VACUUM t',
        ]),
      ),
    ).toEqual([]);
    expect(
      nonIdempotentStatements(
        mk(false, ['CREATE INDEX CONCURRENTLY i ON t (a)', 'DROP INDEX j', 'UPDATE t SET a = 1']),
      ),
    ).toHaveLength(3);
  });

  it('refuses to run when the session role is not the expected owner role', async () => {
    const h = await fresh();
    await expect(runMigrations(h, { ownerRole: 'mg_owner' })).rejects.toThrow(
      /expected "mg_owner"/,
    );
  });

  it('keeps the original error when cleanup fails (unlock error does not mask it)', async () => {
    const h = await fresh();
    const dir = copyMigrations();
    addMigration(
      dir,
      '9003_test_broken2',
      'SELECT * FROM does_not_exist_2;\n',
      Date.now() + 30_000,
    );
    const real = h.runner.bind(h);
    h.runner = async () => {
      const conn = await real();
      return {
        run: (sql: string) =>
          sql.includes('pg_advisory_unlock')
            ? Promise.reject(new Error('unlock boom'))
            : conn.run(sql),
        release: conn.release,
      };
    };
    await expect(runMigrations(h, { dir })).rejects.toThrow(/does_not_exist_2/);
  });
});
