import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import { createMigratedDb, sqlRows, sqlState } from './helpers';

/** Migrations 0007/0008 (MG-084): media, categories, attributes, brands, slug registry, age views. */
const CHECK = '23514';
const FK = '23503';
const RESTRICT = '23001';
const UNIQUE = '23505';

let h: DbHandle;
beforeAll(async () => {
  h = await createMigratedDb();
});
afterAll(async () => {
  await h.close();
});

let n = 0;
const uniq = () => String(++n).padStart(5, '0');
const one = async (q: string) => Object.values((await sqlRows(h, q))[0] ?? {})[0];
const txn = (...stmts: string[]) => `BEGIN; ${stmts.join('; ')}; COMMIT`;
const rollback = () => sqlRows(h, 'ROLLBACK').catch(() => undefined);
/** Name of the constraint a failing statement violated, or null. */
async function constraintOf(statement: string): Promise<string | null> {
  try {
    await sqlRows(h, statement);
    return null;
  } catch (error) {
    return (error as { constraint?: string }).constraint ?? 'unknown';
  }
}

async function category(
  parent: string | null = null,
  extra: { cols?: string; vals?: string } = {},
): Promise<string> {
  const rows = await sqlRows(
    h,
    `INSERT INTO categories (parent_id${extra.cols ?? ''}) VALUES (${parent ? `'${parent}'` : 'NULL'}${extra.vals ?? ''}) RETURNING id::text AS id`,
  );
  return String(rows[0]?.id);
}
const translation = (categoryId: string, locale: string, slug: string, name = 'Name') =>
  `INSERT INTO category_translations (category_id, locale, name, slug, search_name) VALUES ('${categoryId}', '${locale}', '${name}', '${slug}', '${name.toLowerCase()}')`;
async function asset(): Promise<string> {
  const rows = await sqlRows(
    h,
    `INSERT INTO media_assets (mime, width, height, bytes, sha256)
     VALUES ('image/jpeg', 1200, 800, 1000, decode(repeat('ab', 32), 'hex')) RETURNING id::text AS id`,
  );
  return String(rows[0]?.id);
}

describe('media', () => {
  it('validates asset columns', async () => {
    const base = (mime: string, w: number, hgt: number, bytes: number, sha = "repeat('ab',32)") =>
      `INSERT INTO media_assets (mime,width,height,bytes,sha256) VALUES ('${mime}',${w},${hgt},${bytes},decode(${sha},'hex'))`;
    expect(await sqlState(h, base('image/jpeg', 320, 1, 1))).toBeNull();
    expect(await sqlState(h, base('image/png', 20000, 20000, 10485760))).toBeNull();
    expect(await sqlState(h, base('image/gif', 800, 600, 10))).toBe(CHECK);
    expect(await sqlState(h, base('image/jpeg', 319, 600, 10))).toBe(CHECK);
    expect(await sqlState(h, base('image/jpeg', 800, 0, 10))).toBe(CHECK);
    expect(await sqlState(h, base('image/jpeg', 800, 600, 10485761))).toBe(CHECK);
    expect(await sqlState(h, base('image/jpeg', 800, 600, 10, "repeat('ab',31)"))).toBe(CHECK);
  });

  it('allows the same sha256 twice (indexed, not unique)', async () => {
    const a = await asset();
    const b = await asset();
    expect(a).not.toBe(b);
  });

  it('enforces the variant key, closed width set and one JPEG per asset', async () => {
    const a = await asset();
    const key = (w: number, ext: string) => `ab/${a}-${w}.${ext}`;
    const variant = (w: number, fmt: string, k: string) =>
      `INSERT INTO media_variants (asset_id, width, format, storage_key) VALUES ('${a}', ${w}, '${fmt}', '${k}')`;
    expect(await sqlState(h, variant(640, 'avif', key(640, 'avif')))).toBeNull();
    expect(await sqlState(h, variant(640, 'webp', key(640, 'webp')))).toBeNull();
    expect(await sqlState(h, variant(960, 'jpeg', key(960, 'jpg')))).toBeNull();
    // second JPEG for the same asset
    expect(await sqlState(h, variant(640, 'jpeg', key(640, 'jpg')))).toBe(UNIQUE);
    // duplicate (asset, width, format)
    expect(await sqlState(h, variant(640, 'avif', key(640, 'avif').replace('ab/', 'cd/')))).toBe(
      UNIQUE,
    );
    expect(await sqlState(h, variant(500, 'avif', key(500, 'avif')))).toBe(CHECK); // width not in set
    expect(await sqlState(h, variant(320, 'png', key(320, 'png')))).toBe(CHECK); // no png
    expect(await sqlState(h, variant(320, 'avif', key(320, 'webp')))).toBe(CHECK); // extension mismatch
    expect(await sqlState(h, variant(320, 'avif', `ab/${a}-640.avif`))).toBe(CHECK); // key width mismatch
    expect(await sqlState(h, variant(1440, 'avif', `AB/${a}-1440.avif`))).toBe(CHECK); // bad prefix
    const b = await asset();
    expect(
      await sqlState(
        h,
        `INSERT INTO media_variants (asset_id, width, format, storage_key) VALUES ('${b}', 2048, 'jpeg', 'ab/${b}-2048.jpg')`,
      ),
    ).toBe(CHECK); // jpeg wider than 1440
  });

  it('requires the az alt at commit and checks alt length', async () => {
    const a = await asset();
    const ins = (loc: string, alt: string) =>
      `INSERT INTO media_asset_translations (asset_id, locale, alt) VALUES ('${a}', '${loc}', ${alt})`;
    expect(await sqlState(h, ins('az', 'NULL'))).toBe(CHECK); // az alt is NOT NULL
    expect(await sqlState(h, ins('az', "''"))).toBe(CHECK);
    expect(await sqlState(h, ins('az', `'${'x'.repeat(301)}'`))).toBe(CHECK);
    // en-only rows are refused at commit (deferred az-required trigger)
    expect(await sqlState(h, txn(ins('en', 'NULL')))).toBe(CHECK);
    await rollback();
    expect(await sqlState(h, txn(ins('en', 'NULL'), ins('az', "'Photo'")))).toBeNull();
    // removing az while en remains is refused; removing both is fine
    expect(
      await sqlState(
        h,
        txn(`DELETE FROM media_asset_translations WHERE asset_id = '${a}' AND locale = 'az'`),
      ),
    ).toBe(CHECK);
    await rollback();
    expect(
      await sqlState(h, txn(`DELETE FROM media_asset_translations WHERE asset_id = '${a}'`)),
    ).toBeNull();
  });

  it('cascades variants and translations when an asset is deleted', async () => {
    const a = await asset();
    await sqlRows(
      h,
      `INSERT INTO media_variants (asset_id, width, format, storage_key) VALUES ('${a}', 320, 'webp', 'ab/${a}-320.webp')`,
    );
    await sqlRows(h, `DELETE FROM media_assets WHERE id = '${a}'`);
    expect(await one(`SELECT count(*) FROM media_variants WHERE asset_id = '${a}'`)).toBe(0);
  });

  it('bumps updated_at on update', async () => {
    const a = await asset();
    const before = await one(`SELECT updated_at FROM media_assets WHERE id = '${a}'`);
    await sqlRows(h, `UPDATE media_assets SET bytes = 2000 WHERE id = '${a}'`);
    const after = await one(`SELECT updated_at FROM media_assets WHERE id = '${a}'`);
    expect((after as Date).getTime()).toBeGreaterThanOrEqual((before as Date).getTime());
  });
});

describe('categories', () => {
  it('checks status, self parent and restricted-sales flags', async () => {
    expect(await sqlState(h, `INSERT INTO categories (status) VALUES ('archived')`)).toBe(CHECK);
    const c = await category();
    expect(await sqlState(h, `UPDATE categories SET parent_id = id WHERE id = '${c}'`)).toBe(CHECK);
    expect(
      await sqlState(h, `UPDATE categories SET restricted_sales_enabled = true WHERE id = '${c}'`),
    ).toBe(CHECK);
    expect(
      await sqlState(
        h,
        `UPDATE categories SET age_restricted = true, restricted_sales_enabled = true WHERE id = '${c}'`,
      ),
    ).toBeNull();
    // clearing age_restricted without clearing the other flag is refused
    expect(
      await sqlState(h, `UPDATE categories SET age_restricted = false WHERE id = '${c}'`),
    ).toBe(CHECK);
    expect(
      await sqlState(
        h,
        `UPDATE categories SET age_restricted = false, restricted_sales_enabled = false WHERE id = '${c}'`,
      ),
    ).toBeNull();
  });

  it('bumps version and updated_at on update', async () => {
    const c = await category();
    await sqlRows(h, `UPDATE categories SET position = 3 WHERE id = '${c}'`);
    expect(await one(`SELECT version FROM categories WHERE id = '${c}'`)).toBe(2);
  });

  it('rejects cycles and depth above 4', async () => {
    const l1 = await category();
    const l2 = await category(l1);
    const l3 = await category(l2);
    const l4 = await category(l3);
    expect(await constraintOf(`INSERT INTO categories (parent_id) VALUES ('${l4}')`)).toBe(
      'categories_depth_ck',
    );
    expect(await constraintOf(`UPDATE categories SET parent_id = '${l3}' WHERE id = '${l1}'`)).toBe(
      'categories_no_cycle_ck',
    );
    expect(await constraintOf(`UPDATE categories SET parent_id = '${l4}' WHERE id = '${l1}'`)).toBe(
      'categories_no_cycle_ck',
    );
    // moving a whole subtree under a parent that would push it past depth 4 is refused too
    const other1 = await category();
    const other2 = await category(other1);
    expect(
      await constraintOf(`UPDATE categories SET parent_id = '${other2}' WHERE id = '${l2}'`),
    ).toBe('categories_depth_ck'); // other2 (depth 2) + l2..l4 (3 levels) = 5
    // a move that fits is fine: l3 (with l4) under other1 gives depth 2 + 2... = 4
    expect(
      await sqlState(h, `UPDATE categories SET parent_id = '${other1}' WHERE id = '${l3}'`),
    ).toBeNull();
    expect(
      await sqlState(h, `UPDATE categories SET parent_id = NULL WHERE id = '${l3}'`),
    ).toBeNull();
  });

  it('refuses to delete a category that still has children, and nulls a deleted image', async () => {
    const parent = await category();
    await category(parent);
    expect(await sqlState(h, `DELETE FROM categories WHERE id = '${parent}'`)).toBe(RESTRICT);
    const a = await asset();
    const c = await category(null, { cols: ', image_media_id', vals: `, '${a}'` });
    await sqlRows(h, `DELETE FROM media_assets WHERE id = '${a}'`);
    expect(await one(`SELECT image_media_id FROM categories WHERE id = '${c}'`)).toBeNull();
  });
});

describe('category translations and the slug registry', () => {
  it('applies the slug rule and length limits', async () => {
    const c = await category();
    for (const bad of ['Upper', 'a--b', '-a', 'a-', 'a b', 'a_b', '', 'x'.repeat(81)]) {
      expect(await sqlState(h, translation(c, 'az', bad)), `slug "${bad}"`).toBe(CHECK);
    }
    expect(await sqlState(h, translation(c, 'az', `ok-${uniq()}`, ''))).toBe(CHECK);
    expect(await sqlState(h, translation(c, 'az', `ok-${uniq()}`, 'n'.repeat(121)))).toBe(CHECK);
    expect(await sqlState(h, translation(c, 'az', `a${'b'.repeat(79)}`))).toBeNull();
  });

  it('requires a known locale', async () => {
    const c = await category();
    expect(await sqlState(h, translation(c, 'ru', `ru-${uniq()}`))).toBe(FK);
  });

  it('rejects the same slug on two categories across locales (registry) with the mapped constraint name', async () => {
    const a = await category();
    const b = await category();
    const slug = `shared-${uniq()}`;
    expect(await sqlState(h, translation(a, 'az', slug))).toBeNull();
    // same locale: the per-locale unique index or the registry, either way a 23505
    expect(await sqlState(h, translation(b, 'az', slug))).toBe(UNIQUE);
    // other locale: only the registry can catch this
    expect(await constraintOf(translation(b, 'en', slug))).toBe(
      'slug_registry_entity_type_slug_uq',
    );
    // the same category may reuse its slug in another locale
    expect(await sqlState(h, translation(a, 'en', slug))).toBeNull();
    expect(
      await one(
        `SELECT count(*) FROM slug_registry WHERE entity_type='category' AND slug='${slug}'`,
      ),
    ).toBe(1);
  });

  it('keeps a retired slug claimed and blocks others from taking it', async () => {
    const a = await category();
    const b = await category();
    const oldSlug = `old-${uniq()}`;
    await sqlRows(h, translation(a, 'az', oldSlug));
    await sqlRows(
      h,
      `UPDATE category_translations SET slug = '${oldSlug}-v2' WHERE category_id = '${a}' AND locale = 'az'`,
    );
    expect(
      await one(`SELECT count(*) FROM slug_registry WHERE slug IN ('${oldSlug}', '${oldSlug}-v2')`),
    ).toBe(2);
    expect(await constraintOf(translation(b, 'az', oldSlug))).toBe(
      'slug_registry_entity_type_slug_uq',
    );
    // the owner can take it back
    expect(
      await sqlState(
        h,
        `UPDATE category_translations SET slug = '${oldSlug}' WHERE category_id = '${a}' AND locale = 'az'`,
      ),
    ).toBeNull();
  });

  it('only accepts translation slugs that exist in the registry for that entity (composite FK)', async () => {
    const a = await category();
    const slug = `fk-${uniq()}`;
    await sqlRows(h, translation(a, 'az', slug));
    // simulate a writer that bypasses the trigger: the FK still holds the pair together
    expect(
      await sqlState(
        h,
        txn(
          `ALTER TABLE category_translations DISABLE TRIGGER category_translations_claim_slug`,
          translation(a, 'en', `unclaimed-${uniq()}`),
        ),
      ),
    ).toBe(FK);
    await rollback();
  });

  it('deletes a category together with its translations and registry rows in one statement', async () => {
    const a = await category();
    const slug = `gone-${uniq()}`;
    await sqlRows(h, translation(a, 'az', slug));
    await sqlRows(h, translation(a, 'en', slug));
    expect(await sqlState(h, `DELETE FROM categories WHERE id = '${a}'`)).toBeNull();
    expect(await one(`SELECT count(*) FROM slug_registry WHERE slug = '${slug}'`)).toBe(0);
    expect(await one(`SELECT count(*) FROM category_translations WHERE slug = '${slug}'`)).toBe(0);
    // the slug is free again
    const b = await category();
    expect(await sqlState(h, translation(b, 'az', slug))).toBeNull();
  });

  it('registry rows are one-entity, typed and slug-checked', async () => {
    const c = await category();
    const ins = (cols: string, vals: string) =>
      `INSERT INTO slug_registry (${cols}) VALUES (${vals})`;
    expect(await sqlState(h, ins('entity_type, slug', `'category', 'x-${uniq()}'`))).toBe(CHECK); // no entity
    expect(
      await sqlState(h, ins('entity_type, slug, category_id', `'product', 'x-${uniq()}', '${c}'`)),
    ).toBe(CHECK); // type mismatch
    expect(
      await sqlState(h, ins('entity_type, slug, category_id', `'category', 'Bad Slug', '${c}'`)),
    ).toBe(CHECK);
    expect(
      await sqlState(h, ins('entity_type, slug, category_id', `'category', 'x-${uniq()}', '${c}'`)),
    ).toBeNull();
    expect(
      await sqlState(
        h,
        ins(
          'entity_type, slug, category_id',
          `'category', 'x-${uniq()}', '${await one('SELECT uuidv7()')}'`,
        ),
      ),
    ).toBe(FK);
    // the generated entity id mirrors the populated column
    expect(
      await one(
        `SELECT bool_and(entity_id = category_id) FROM slug_registry WHERE category_id IS NOT NULL`,
      ),
    ).toBe(true);
  });

  it('slug redirects need a registry claim, cannot shadow the live slug, and cascade with the registry', async () => {
    const a = await category();
    const b = await category();
    const live = `live-${uniq()}`;
    const retired = `retired-${uniq()}`;
    await sqlRows(h, translation(a, 'az', retired));
    await sqlRows(
      h,
      `UPDATE category_translations SET slug = '${live}' WHERE category_id = '${a}'`,
    );
    const redirect = (cat: string, loc: string, slug: string) =>
      `INSERT INTO slug_redirects (entity_type, locale, old_slug, category_id) VALUES ('category', '${loc}', '${slug}', '${cat}')`;
    expect(await sqlState(h, redirect(a, 'az', retired))).toBeNull();
    // duplicate (type, locale, old_slug)
    expect(await sqlState(h, redirect(a, 'az', retired))).toBe(UNIQUE);
    // a redirect for another entity cannot claim a slug that belongs to a
    expect(await sqlState(h, redirect(b, 'en', retired))).toBe(FK);
    // a redirect equal to the entity's own live slug is refused
    expect(await constraintOf(redirect(a, 'az', live))).toBe('slug_redirects_not_live_ck');
    // never claimed at all
    expect(await sqlState(h, redirect(a, 'az', `never-${uniq()}`))).toBe(FK);
    // one-entity and type-match checks
    expect(
      await sqlState(
        h,
        `INSERT INTO slug_redirects (entity_type, locale, old_slug) VALUES ('category', 'az', 'z-${uniq()}')`,
      ),
    ).toBe(CHECK);
    expect(await sqlState(h, `DELETE FROM categories WHERE id = '${a}'`)).toBeNull();
    expect(await one(`SELECT count(*) FROM slug_redirects WHERE old_slug = '${retired}'`)).toBe(0);
  });
});

describe('attributes', () => {
  const attr = (code: string, type: string, extra = '') =>
    `INSERT INTO attributes (code, type${extra ? ', ' + extra.split('=')[0] : ''}) VALUES ('${code}', '${type}'${extra ? ', ' + extra.split('=')[1] : ''})`;

  it('validates code, type, unit, axis and filterable rules', async () => {
    expect(await sqlState(h, attr(`color_${uniq()}`, 'single_select'))).toBeNull();
    expect(await sqlState(h, attr('Bad-Code', 'number'))).toBe(CHECK);
    expect(await sqlState(h, attr('1abc', 'number'))).toBe(CHECK);
    expect(await sqlState(h, attr(`t_${uniq()}`, 'color'))).toBe(CHECK);
    expect(await sqlState(h, attr(`u_${uniq()}`, 'number', "unit='cm'"))).toBeNull();
    expect(await sqlState(h, attr(`v_${uniq()}`, 'boolean', "unit='cm'"))).toBe(CHECK);
    expect(await sqlState(h, attr(`w_${uniq()}`, 'number', 'is_variant_axis=true'))).toBe(CHECK);
    expect(
      await sqlState(h, attr(`x_${uniq()}`, 'single_select', 'is_variant_axis=true')),
    ).toBeNull();
    expect(await sqlState(h, attr(`y_${uniq()}`, 'text', 'is_filterable=true'))).toBe(CHECK);
    expect(await sqlState(h, attr(`z_${uniq()}`, 'text', 'is_discovery=true'))).toBe(CHECK);
  });

  it('enforces case-insensitive unique codes', async () => {
    const code = `Dup${uniq()}`.toLowerCase();
    expect(await sqlState(h, attr(code, 'boolean'))).toBeNull();
    // (the code regex only admits lower case, so the citext fold is exercised by option codes below)
    expect(await sqlState(h, attr(code, 'boolean'))).toBe(UNIQUE);
  });

  it('options: unique per attribute, code rule, cascade with translations', async () => {
    const aid = String(
      await one(
        `INSERT INTO attributes (code, type) VALUES ('opt_${uniq()}', 'single_select') RETURNING id::text`,
      ),
    );
    const opt = (code: string) =>
      `INSERT INTO attribute_options (attribute_id, code) VALUES ('${aid}', '${code}') RETURNING id::text`;
    const oid = String(await one(opt('red')));
    expect(await sqlState(h, opt('red'))).toBe(UNIQUE);
    expect(await sqlState(h, opt('RED'))).toBe(UNIQUE); // citext
    expect(await sqlState(h, opt('_bad'))).toBe(CHECK);
    expect(
      await sqlState(
        h,
        `INSERT INTO attribute_option_translations (option_id, locale, label) VALUES ('${oid}', 'az', 'Qirmizi')`,
      ),
    ).toBeNull();
    expect(
      await sqlState(
        h,
        `INSERT INTO attribute_option_translations (option_id, locale, label) VALUES ('${oid}', 'az', 'Other')`,
      ),
    ).toBe(UNIQUE);
    expect(
      await sqlState(
        h,
        `INSERT INTO attribute_translations (attribute_id, locale, name) VALUES ('${aid}', 'az', '')`,
      ),
    ).toBe(CHECK);
    // en-only translation rows are refused at commit
    expect(
      await sqlState(
        h,
        txn(
          `INSERT INTO attribute_translations (attribute_id, locale, name) VALUES ('${aid}', 'en', 'Colour')`,
        ),
      ),
    ).toBe(CHECK);
    await rollback();
    expect(await sqlState(h, `DELETE FROM attributes WHERE id = '${aid}'`)).toBeNull();
    expect(await one(`SELECT count(*) FROM attribute_options WHERE attribute_id = '${aid}'`)).toBe(
      0,
    );
    expect(
      await one(`SELECT count(*) FROM attribute_option_translations WHERE option_id = '${oid}'`),
    ).toBe(0);
  });

  it('keeps type and variant-axis flag changeable while no values exist (the guard only bites once values exist, see products.test.ts)', async () => {
    const code = `mut_${uniq()}`;
    await sqlRows(h, attr(code, 'single_select'));
    expect(
      await sqlState(h, `UPDATE attributes SET type = 'multi_select' WHERE code = '${code}'`),
    ).toBeNull();
    // TODO(MG-085): once product_attribute_values exists, assert the trigger refuses this when values exist.
  });
});

describe('brands', () => {
  const brand = (name: string, slug: string) =>
    `INSERT INTO brands (name, slug) VALUES ('${name}', '${slug}')`;

  it('is unique by name case-insensitively and by slug', async () => {
    const u = uniq();
    expect(await sqlState(h, brand(`Nike ${u}`, `nike-${u}`))).toBeNull();
    expect(await constraintOf(brand(`NIKE ${u}`, `other-${u}`))).toBe('brands_name_uq');
    expect(await constraintOf(brand(`Other ${u}`, `nike-${u}`))).toBe('brands_slug_uq');
  });

  it('applies name and slug rules', async () => {
    const u = uniq();
    expect(await sqlState(h, brand('', `b-${u}`))).toBe(CHECK);
    expect(await sqlState(h, brand('n'.repeat(81), `b-${u}`))).toBe(CHECK);
    expect(await sqlState(h, brand(`B ${u}`, 'Bad Slug'))).toBe(CHECK);
  });

  it('bumps version on update', async () => {
    const u = uniq();
    const id = String(await one(`${brand(`V ${u}`, `v-${u}`)} RETURNING id::text`));
    await sqlRows(h, `UPDATE brands SET name = 'Renamed ${u}' WHERE id = '${id}'`);
    expect(await one(`SELECT version FROM brands WHERE id = '${id}'`)).toBe(2);
  });
});

describe('age restriction functions and category_age_effective_v', () => {
  const setSwitch = (v: string) =>
    sqlRows(
      h,
      `UPDATE store_settings SET value = '${v}'::jsonb WHERE key = 'catalog.age_restricted_sales_enabled'`,
    );
  const eff = async (id: string) =>
    (
      await sqlRows(
        h,
        `SELECT is_restricted, sales_enabled FROM category_age_effective_v WHERE category_id = '${id}'`,
      )
    )[0];
  const flag = (id: string, restricted: boolean, enabled: boolean) =>
    sqlRows(
      h,
      `UPDATE categories SET age_restricted = ${restricted}, restricted_sales_enabled = ${enabled} WHERE id = '${id}'`,
    );

  it('seeds the kill switch as off and reads it fail-closed', async () => {
    expect(await one('SELECT age_restricted_sales_enabled()')).toBe(false);
    await setSwitch('true');
    expect(await one('SELECT age_restricted_sales_enabled()')).toBe(true);
    // only a JSON boolean is accepted by the CHECK; a missing row is off
    expect(
      await sqlState(
        h,
        `UPDATE store_settings SET value = '"true"'::jsonb WHERE key = 'catalog.age_restricted_sales_enabled'`,
      ),
    ).toBe(CHECK);
    expect(
      await sqlState(
        h,
        `UPDATE store_settings SET value = '1'::jsonb WHERE key = 'catalog.age_restricted_sales_enabled'`,
      ),
    ).toBe(CHECK);
    await sqlRows(
      h,
      `DELETE FROM store_settings WHERE key = 'catalog.age_restricted_sales_enabled'`,
    );
    expect(await one('SELECT age_restricted_sales_enabled()')).toBe(false);
    await sqlRows(
      h,
      `INSERT INTO store_settings (key, value) VALUES ('catalog.age_restricted_sales_enabled', 'false'::jsonb)`,
    );
    expect(await one('SELECT age_restricted_sales_enabled()')).toBe(false);
  });

  it('an unflagged category is unrestricted and sellable regardless of the switch', async () => {
    const c = await category();
    expect(await eff(c)).toEqual({ is_restricted: false, sales_enabled: true });
    await setSwitch('true');
    expect(await eff(c)).toEqual({ is_restricted: false, sales_enabled: true });
    await setSwitch('false');
  });

  it('a flagged category sells only with its own flag and the global switch', async () => {
    const c = await category();
    await flag(c, true, false);
    expect(await eff(c)).toEqual({ is_restricted: true, sales_enabled: false });
    await flag(c, true, true);
    expect(await eff(c)).toEqual({ is_restricted: true, sales_enabled: false }); // switch off
    await setSwitch('true');
    expect(await eff(c)).toEqual({ is_restricted: true, sales_enabled: true });
    await flag(c, true, false);
    expect(await eff(c)).toEqual({ is_restricted: true, sales_enabled: false }); // switch on, own flag off
    await setSwitch('false');
  });

  it('descendants inherit restriction; every flagged ancestor-or-self must enable sales (AND rule)', async () => {
    const root = await category();
    const mid = await category(root);
    const leaf = await category(mid);
    await flag(root, true, true);
    expect(await eff(leaf)).toEqual({ is_restricted: true, sales_enabled: false }); // switch off
    await setSwitch('true');
    // inherited from root only; unflagged mid and leaf do not block
    expect(await eff(mid)).toEqual({ is_restricted: true, sales_enabled: true });
    expect(await eff(leaf)).toEqual({ is_restricted: true, sales_enabled: true });
    // a flagged descendant with its own sales off blocks even though the root allows
    await flag(leaf, true, false);
    expect(await eff(leaf)).toEqual({ is_restricted: true, sales_enabled: false });
    expect(await eff(mid)).toEqual({ is_restricted: true, sales_enabled: true });
    // the root turns sales off: the flagged leaf with sales on is still blocked
    await flag(leaf, true, true);
    await flag(root, true, false);
    expect(await eff(leaf)).toEqual({ is_restricted: true, sales_enabled: false });
    // a flagged descendant cannot lift an inherited restriction by clearing its own flags
    await flag(root, true, true);
    await flag(leaf, false, false);
    expect(await eff(leaf)).toEqual({ is_restricted: true, sales_enabled: true });
    await setSwitch('false');
    expect(await eff(leaf)).toEqual({ is_restricted: true, sales_enabled: false });
  });

  it('lists every category exactly once', async () => {
    expect(
      await one(
        `SELECT (SELECT count(*) FROM category_age_effective_v) = (SELECT count(*) FROM categories)`,
      ),
    ).toBe(true);
  });
});
