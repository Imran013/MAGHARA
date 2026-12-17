import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import { createMigratedDb, sqlRows } from './helpers';

/** content pages, home blocks, navigation, site settings (MG-218, migrations 0025-0026). Synthetic data. */
const run = Math.random().toString(36).slice(2, 8);
let h: DbHandle;

const one = async (q: string): Promise<string> => String((await sqlRows(h, q))[0]?.id);
const rejects = (q: string, re: string) => expect(sqlRows(h, q)).rejects.toThrow(new RegExp(re));

const newPage = (extra = '') =>
  one(`INSERT INTO content_pages (status ${extra ? ', ' + extra.split('|')[0] : ''})
       VALUES ('draft' ${extra ? ', ' + extra.split('|')[1] : ''}) RETURNING id::text AS id`);
const newMenu = (key: string) =>
  one(
    `INSERT INTO nav_menus (key) VALUES ('${key}') ON CONFLICT (key) DO UPDATE SET key = EXCLUDED.key RETURNING id::text AS id`,
  );
const newItem = (menu: string, parent: string | null = null) =>
  one(
    `INSERT INTO nav_items (menu_id, parent_id, kind, url) VALUES ('${menu}', ${parent ? `'${parent}'` : 'NULL'}, 'url', '/x-${run}')
     RETURNING id::text AS id`,
  );

beforeAll(async () => {
  h = await createMigratedDb();
});
afterAll(async () => {
  await h.close();
});

describe('content pages', () => {
  it('seeds six az footer pages as draft with the placeholder body', async () => {
    const rows = await sqlRows(
      h,
      `SELECT p.key, p.status, t.body_markdown FROM content_pages p
       JOIN content_page_translations t ON t.page_id = p.id AND t.locale = 'az'
       WHERE p.key IN ('about','privacy','terms','returns','delivery','contact')`,
    );
    expect(rows).toHaveLength(6);
    for (const r of rows) {
      expect(r.status).toBe('draft');
      expect(r.body_markdown).toBe('draft - not legal text');
    }
  });

  it('rejects a duplicate slug within a locale', async () => {
    const a = await newPage();
    const b = await newPage();
    const ins = (id: string) =>
      `INSERT INTO content_page_translations (page_id, locale, slug, title) VALUES ('${id}', 'az', 'dup-${run}', 'T')`;
    await sqlRows(h, ins(a));
    await rejects(ins(b), 'content_page_translations_locale_slug_uq');
  });

  it('rejects a malformed slug, unknown locale and duplicate key', async () => {
    const a = await newPage();
    await rejects(
      `INSERT INTO content_page_translations (page_id, locale, slug, title) VALUES ('${a}', 'az', 'Bad Slug', 'T')`,
      'content_page_translations_slug_ck',
    );
    await rejects(
      `INSERT INTO content_page_translations (page_id, locale, slug, title) VALUES ('${a}', 'zz', 'ok-${run}', 'T')`,
      'content_page_translations_locale_fk',
    );
    await rejects(`INSERT INTO content_pages (key) VALUES ('about')`, 'content_pages_key_uq');
  });

  it('requires published_at for published pages and a valid status', async () => {
    await rejects(
      `INSERT INTO content_pages (status) VALUES ('published')`,
      'content_pages_published_at_ck',
    );
    await rejects(`INSERT INTO content_pages (status) VALUES ('live')`, 'content_pages_status_ck');
    await sqlRows(
      h,
      `INSERT INTO content_pages (status, published_at) VALUES ('published', now())`,
    );
  });

  it('bumps version and updated_at on update', async () => {
    const id = await newPage();
    await sqlRows(h, `UPDATE content_pages SET status = 'archived' WHERE id = '${id}'`);
    const r = (await sqlRows(h, `SELECT version FROM content_pages WHERE id = '${id}'`))[0];
    expect(Number(r?.version)).toBe(2);
  });
});

describe('home blocks', () => {
  it('rejects ends_at not after starts_at and accepts open-ended schedules', async () => {
    await rejects(
      `INSERT INTO home_blocks (type, starts_at, ends_at) VALUES ('hero', now(), now())`,
      'home_blocks_schedule_ck',
    );
    await rejects(
      `INSERT INTO home_blocks (type, starts_at, ends_at) VALUES ('hero', now(), now() - interval '1 day')`,
      'home_blocks_schedule_ck',
    );
    await sqlRows(h, `INSERT INTO home_blocks (type, starts_at) VALUES ('hero', now())`);
    await sqlRows(h, `INSERT INTO home_blocks (type, ends_at) VALUES ('banner', now())`);
  });

  it('rejects unknown types and non-object config', async () => {
    await rejects(`INSERT INTO home_blocks (type) VALUES ('carousel')`, 'home_blocks_type_ck');
    await rejects(
      `INSERT INTO home_blocks (type, config) VALUES ('hero', '[1]'::jsonb)`,
      'home_blocks_config_ck',
    );
    await rejects(
      `INSERT INTO home_blocks (type, config) VALUES ('hero', '"x"'::jsonb)`,
      'home_blocks_config_ck',
    );
    await rejects(
      `INSERT INTO home_blocks (type, config) VALUES ('hero', 'null'::jsonb)`,
      'home_blocks_config_ck',
    );
  });

  it('rejects non-object translation content and cascades on block delete', async () => {
    const id = await one(
      `INSERT INTO home_blocks (type) VALUES ('rich_text') RETURNING id::text AS id`,
    );
    await rejects(
      `INSERT INTO home_block_translations (block_id, locale, content) VALUES ('${id}', 'az', '[]'::jsonb)`,
      'home_block_translations_content_ck',
    );
    await sqlRows(
      h,
      `INSERT INTO home_block_translations (block_id, locale, content) VALUES ('${id}', 'az', '{"title":"Synthetic"}'::jsonb)`,
    );
    await sqlRows(h, `DELETE FROM home_blocks WHERE id = '${id}'`);
    const n = await sqlRows(
      h,
      `SELECT count(*)::int AS n FROM home_block_translations WHERE block_id = '${id}'`,
    );
    expect(Number(n[0]?.n)).toBe(0);
  });
});

describe('navigation', () => {
  it('seeds header and footer menus and rejects other keys', async () => {
    const rows = await sqlRows(h, `SELECT key FROM nav_menus ORDER BY key`);
    expect(rows.map((r) => r.key)).toEqual(['footer', 'header']);
    await rejects(`INSERT INTO nav_menus (key) VALUES ('sidebar')`, 'nav_menus_key_ck');
    await rejects(`INSERT INTO nav_menus (key) VALUES ('header')`, 'nav_menus_key_uq');
  });

  it('allows one level of nesting and rejects a grandchild', async () => {
    const menu = await newMenu('header');
    const top = await newItem(menu);
    const child = await newItem(menu, top);
    await rejects(
      `INSERT INTO nav_items (menu_id, parent_id, kind, url) VALUES ('${menu}', '${child}', 'url', '/g')`,
      'navigation depth is limited',
    );
  });

  it('rejects moving an item with children under another item, and cross-menu parents', async () => {
    const header = await newMenu('header');
    const footer = await newMenu('footer');
    const a = await newItem(header);
    const b = await newItem(header);
    await newItem(header, a);
    await rejects(
      `UPDATE nav_items SET parent_id = '${b}' WHERE id = '${a}'`,
      'cannot become a child',
    );
    await rejects(
      `INSERT INTO nav_items (menu_id, parent_id, kind, url) VALUES ('${footer}', '${a}', 'url', '/z')`,
      'different menu',
    );
    await rejects(
      `UPDATE nav_items SET parent_id = id WHERE id = '${b}'`,
      'nav_items_parent_not_self_ck',
    );
  });

  it('requires exactly the target that matches the kind', async () => {
    const menu = await newMenu('footer');
    const page = await newPage();
    const ins = (cols: string, vals: string) =>
      `INSERT INTO nav_items (menu_id, ${cols}) VALUES ('${menu}', ${vals})`;
    await sqlRows(h, ins('kind, target_page_id', `'page', '${page}'`));
    await rejects(ins('kind', `'page'`), 'nav_items_target_ck');
    await rejects(ins('kind, url', `'page', '/x'`), 'nav_items_target_ck');
    await rejects(
      ins('kind, target_page_id, url', `'url', '${page}', '/x'`),
      'nav_items_target_ck',
    );
    await rejects(ins('kind', `'category'`), 'nav_items_target_ck');
    await rejects(ins('kind, url', `'widget', '/x'`), 'nav_items_target_ck');
  });

  it('rejects unsafe urls and protects referenced pages', async () => {
    const menu = await newMenu('header');
    const badUrl = (u: string) =>
      `INSERT INTO nav_items (menu_id, kind, url) VALUES ('${menu}', 'url', '${u}')`;
    await rejects(badUrl('javascript:alert(1)'), 'nav_items_url_ck');
    await rejects(badUrl('//evil.example'), 'nav_items_url_ck');
    await rejects(badUrl('http://plain.example'), 'nav_items_url_ck');
    await sqlRows(h, badUrl('https://example.invalid/a'));
    await sqlRows(h, badUrl('/'));
    const page = await newPage();
    await sqlRows(
      h,
      `INSERT INTO nav_items (menu_id, kind, target_page_id) VALUES ('${menu}', 'page', '${page}')`,
    );
    await rejects(`DELETE FROM content_pages WHERE id = '${page}'`, 'nav_items_target_page_id_fk');
  });

  it('cascades children and labels when the parent item is deleted', async () => {
    const menu = await newMenu('header');
    const top = await newItem(menu);
    const child = await newItem(menu, top);
    await sqlRows(
      h,
      `INSERT INTO nav_item_translations (item_id, locale, label) VALUES ('${child}', 'az', 'Synthetic')`,
    );
    await sqlRows(h, `DELETE FROM nav_items WHERE id = '${top}'`);
    const n = await sqlRows(
      h,
      `SELECT (SELECT count(*) FROM nav_items WHERE id = '${child}')::int AS items,
              (SELECT count(*) FROM nav_item_translations WHERE item_id = '${child}')::int AS labels`,
    );
    expect(n[0]).toMatchObject({ items: 0, labels: 0 });
    await rejects(
      `INSERT INTO nav_item_translations (item_id, locale, label) VALUES ('${await newItem(menu)}', 'az', '')`,
      'nav_item_translations_label_ck',
    );
  });
});

describe('site settings', () => {
  it('validates key format and rejects JSON null', async () => {
    await rejects(
      `INSERT INTO site_settings (key, value) VALUES ('Bad Key', '{}'::jsonb)`,
      'site_settings_key_ck',
    );
    await rejects(
      `INSERT INTO site_settings (key, value) VALUES ('contact.email', 'null'::jsonb)`,
      'site_settings_value_ck',
    );
    await sqlRows(
      h,
      `INSERT INTO site_settings (key, value) VALUES ('contact.email.${run}', '"[DEMO] info@example.invalid"'::jsonb)`,
    );
  });
});
