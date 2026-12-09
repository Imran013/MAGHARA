import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { is } from 'drizzle-orm';
import { PgTable as PgTableClass } from 'drizzle-orm/pg-core';
import { renderManifest } from '../../../scripts/db/generate';
import { MIGRATIONS_DIR, loadMigrations, nonIdempotentStatements } from '@/db/migrate';
import * as schema from '@/db/schema';
import { createMigratedDb, sqlRows } from './helpers';

describe('migration files', () => {
  const sqlFiles = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql'));

  it('follow NNNN_<module>_<verb>_<object>.sql naming and match the journal', () => {
    for (const f of sqlFiles) expect(f).toMatch(/^\d{4}_[a-z0-9]+(_[a-z0-9]+)+\.sql$/);
    expect(loadMigrations().map((m) => `${m.tag}.sql`)).toEqual([...sqlFiles].sort());
  });

  it('carry the four review header lines', () => {
    for (const f of sqlFiles) {
      const head = readFileSync(`${MIGRATIONS_DIR}${f}`, 'utf8').split('\n').slice(0, 6).join('\n');
      for (const key of ['lock', 'duration', 'safe-during-traffic', 'rollback']) {
        expect(head, `${f} header "-- ${key}:"`).toMatch(new RegExp(`^-- ${key}: .+`, 'm'));
      }
    }
  });

  it('never use drizzle push semantics or destructive statements without review', () => {
    for (const f of sqlFiles) {
      const sql = readFileSync(`${MIGRATIONS_DIR}${f}`, 'utf8');
      expect(sql, f).not.toMatch(/\b(DROP\s+(TABLE|SCHEMA|DATABASE)|TRUNC\w+\s+TABLE)\b/i);
    }
  });

  it('-- no-transaction files contain only idempotent statements (IF [NOT] EXISTS)', () => {
    for (const m of loadMigrations()) {
      expect(nonIdempotentStatements(m), m.tag).toEqual([]);
    }
  });

  it('manifest is in sync with the journal (regenerate with npm run db:generate)', () => {
    expect(readFileSync(new URL('../../../src/db/manifest.ts', import.meta.url), 'utf8')).toBe(
      renderManifest(),
    );
  });

  it('Drizzle table definitions match the migrated database columns', async () => {
    const h = await createMigratedDb();
    try {
      const tables = Object.values(schema as Record<string, unknown>).filter((v): v is PgTable =>
        is(v, PgTableClass),
      );
      expect(tables.length).toBeGreaterThanOrEqual(5);
      for (const table of tables) {
        const cfg = getTableConfig(table);
        const rows = await sqlRows(
          h,
          `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${cfg.name}'`,
        );
        const actual = rows.map((r) => String(r.column_name)).sort();
        const declared = cfg.columns
          .map((c) => c.name.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`))
          .sort();
        expect(actual, cfg.name).toEqual(declared);
      }
    } finally {
      await h.close();
    }
  });
});
