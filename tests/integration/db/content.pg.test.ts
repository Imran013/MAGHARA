import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { sqlRows, testDatabaseUrl } from './helpers';

/** Read-only grant checks for the M9 content tables on real PostgreSQL (MG-218). Runs under npm run test:pg. */
const url = testDatabaseUrl();
const tables = [
  'content_pages',
  'content_page_translations',
  'home_blocks',
  'home_block_translations',
  'nav_menus',
  'nav_items',
  'nav_item_translations',
  'site_settings',
];

describe.skipIf(!url)('content grants (real PostgreSQL)', () => {
  let h: DbHandle;
  const one = async (q: string) => Object.values((await sqlRows(h, q))[0] ?? {})[0];
  beforeAll(async () => {
    h = await createDb(url!, { poolMax: 1 });
  });
  afterAll(async () => {
    await h.close();
  });

  it('mg_analytics has no privilege on any content table', async () => {
    for (const t of tables) {
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        expect(await one(`SELECT has_table_privilege('mg_analytics', 'public.${t}', '${p}')`)).toBe(
          false,
        );
      }
    }
  });

  it('mg_app has DML but no TRUNCATE on content tables', async () => {
    for (const t of tables) {
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        expect(await one(`SELECT has_table_privilege('mg_app', 'public.${t}', '${p}')`)).toBe(true);
      }
      expect(await one(`SELECT has_table_privilege('mg_app', 'public.${t}', 'TRUNCATE')`)).toBe(
        false,
      );
    }
  });

  it('nav_items_tree_guard is not executable by PUBLIC', async () => {
    expect(
      await one(
        "SELECT has_function_privilege('public', 'public.nav_items_tree_guard()', 'EXECUTE')",
      ),
    ).toBe(false);
  });
});
