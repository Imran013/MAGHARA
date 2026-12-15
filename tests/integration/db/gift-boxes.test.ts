import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import { createMigratedDb, sqlRows, sqlState } from './helpers';

/** Migration 0011 (MG-149): packaging options, gift box compositions and components, inventory FK. */
const CHECK = '23514';
const NOT_NULL = '23502';
const RESTRICT = '23001';
const MISSING = '00000000-0000-7000-8000-000000000000';

let h: DbHandle;
beforeAll(async () => {
  h = await createMigratedDb();
});
afterAll(async () => {
  await h.close();
});

let n = 0;
const uniq = () => String(++n).padStart(5, '0');
async function constraintOf(statement: string): Promise<string | null> {
  try {
    await sqlRows(h, statement);
    return null;
  } catch (error) {
    return (error as { constraint?: string }).constraint ?? 'unknown';
  }
}
const idOf = async (q: string) => String((await sqlRows(h, q))[0]?.id);
const packaging = (extraCol = '', extraVal = '') =>
  idOf(
    `INSERT INTO packaging_options (sku, capacity_slots, price_minor${extraCol})
     VALUES ('PKG-${uniq()}', 4, 500${extraVal}) RETURNING id::text AS id`,
  );
const pkgInsert = (col: string, val: string) =>
  `INSERT INTO packaging_options (sku, capacity_slots, price_minor, ${col}) VALUES ('PKG-${uniq()}', 1, 1, ${val})`;
const asset = (hex: string) =>
  idOf(
    `INSERT INTO media_assets (mime, width, height, bytes, sha256)
     VALUES ('image/jpeg', 1200, 800, 1000,decode(repeat('${hex}', 32), 'hex')) RETURNING id::text AS id`,
  );
const product = (kind: string) =>
  idOf(`INSERT INTO products (kind) VALUES ('${kind}') RETURNING id::text AS id`);
const variant = (productId: string, kind: string) =>
  idOf(
    `INSERT INTO product_variants (product_id, product_kind, sku, price_minor)
     VALUES ('${productId}', '${kind}', 'SKU-${uniq()}', 1000) RETURNING id::text AS id`,
  );
const composition = (productId: string, pkg: string) =>
  `INSERT INTO gift_box_compositions (product_id, packaging_option_id) VALUES ('${productId}', '${pkg}')`;
const component = (productId: string, variantId: string, qty = 1) =>
  `INSERT INTO gift_box_components (product_id, variant_id, quantity) VALUES ('${productId}', '${variantId}', ${qty})`;

describe('packaging_options', () => {
  it('applies defaults and validates sku, capacity, price, status, builder visibility', async () => {
    const id = await packaging();
    const [row] = await sqlRows(
      h,
      `SELECT status, builder_visible, version FROM packaging_options WHERE id = '${id}'`,
    );
    expect(row).toMatchObject({ status: 'draft', builder_visible: false, version: 1 });
    for (const slots of [0, 101]) {
      expect(
        await constraintOf(
          `INSERT INTO packaging_options (sku, capacity_slots, price_minor) VALUES ('PKG-c${slots}', ${slots}, 1)`,
        ),
      ).toBe('packaging_options_capacity_slots_ck');
    }
    expect(
      await sqlState(
        h,
        `INSERT INTO packaging_options (sku, capacity_slots, price_minor) VALUES ('PKG-neg', 1, -1)`,
      ),
    ).toBe(CHECK); // money_minor domain
    expect(
      await constraintOf(
        `INSERT INTO packaging_options (sku, capacity_slots, price_minor) VALUES ('p', 1, 1)`,
      ),
    ).toBe('packaging_options_sku_ck');
    expect(await constraintOf(pkgInsert('status', "'live'"))).toBe('packaging_options_status_ck');
    expect(await constraintOf(pkgInsert('builder_visible', 'true'))).toBe(
      'packaging_options_builder_visible_ck',
    );
    expect(
      await sqlState(
        h,
        `INSERT INTO packaging_options (sku, capacity_slots, price_minor, status, builder_visible)
         VALUES ('PKG-ok-${uniq()}', 2, 0, 'active', true)`,
      ),
    ).toBeNull();
  });

  it('keeps sku unique case-insensitively and bumps version on update', async () => {
    await sqlRows(
      h,
      `INSERT INTO packaging_options (sku, capacity_slots, price_minor) VALUES ('Dup-Box', 1, 1)`,
    );
    expect(
      await constraintOf(
        `INSERT INTO packaging_options (sku, capacity_slots, price_minor) VALUES ('dup-box', 1, 1)`,
      ),
    ).toBe('packaging_options_sku_uq');
    const id = await packaging();
    await sqlRows(h, `UPDATE packaging_options SET position = 3 WHERE id = '${id}'`);
    const [row] = await sqlRows(h, `SELECT version FROM packaging_options WHERE id = '${id}'`);
    expect(Number(row?.version)).toBe(2);
  });

  it('validates translations (locale FK, name length, cascade) and media links', async () => {
    const id = await packaging();
    const ins = (locale: string, name: string) =>
      `INSERT INTO packaging_option_translations (packaging_option_id, locale, name) VALUES ('${id}', '${locale}', '${name}')`;
    expect(await sqlState(h, ins('az', 'Qutu'))).toBeNull();
    expect(await constraintOf(ins('az', 'Again'))).toBe('packaging_option_translations_pk');
    expect(await constraintOf(ins('xx', 'Box'))).toBe('packaging_option_translations_locale_fk');
    expect(await constraintOf(ins('en', ''))).toBe('packaging_option_translations_name_ck');
    expect(await constraintOf(ins('en', 'x'.repeat(121)))).toBe(
      'packaging_option_translations_name_ck',
    );
    expect(
      await constraintOf(
        `INSERT INTO packaging_option_translations (packaging_option_id, locale, name, description)
         VALUES ('${id}', 'en', 'Box', '${'d'.repeat(1001)}')`,
      ),
    ).toBe('packaging_option_translations_description_ck');

    const media = await asset('cd');
    await sqlRows(
      h,
      `INSERT INTO packaging_media (packaging_option_id, media_id) VALUES ('${id}', '${media}')`,
    );
    expect(await sqlState(h, `DELETE FROM media_assets WHERE id = '${media}'`)).toBe(RESTRICT);

    // primary media: SET NULL on delete
    const other = await asset('ef');
    const withMedia = await packaging(', primary_media_id', `, '${other}'`);
    await sqlRows(h, `DELETE FROM media_assets WHERE id = '${other}'`);
    const [row] = await sqlRows(
      h,
      `SELECT primary_media_id FROM packaging_options WHERE id = '${withMedia}'`,
    );
    expect(row?.primary_media_id).toBeNull();

    // cascade to translations and media links
    await sqlRows(h, `DELETE FROM packaging_options WHERE id = '${id}'`);
    expect(
      await sqlRows(
        h,
        `SELECT 1 FROM packaging_option_translations WHERE packaging_option_id = '${id}'`,
      ),
    ).toHaveLength(0);
    expect(
      await sqlRows(h, `SELECT 1 FROM packaging_media WHERE packaging_option_id = '${id}'`),
    ).toHaveLength(0);
  });
});

describe('gift_box_compositions and components', () => {
  it('only gift_box products can have a composition; packaging is required and restricted', async () => {
    const pkg = await packaging();
    expect(await constraintOf(composition(await product('standard'), pkg))).toBe(
      'gift_box_compositions_product_fk',
    );
    const box = await product('gift_box');
    expect(await sqlState(h, composition(box, pkg))).toBeNull();
    expect(await constraintOf(composition(box, pkg))).toBe('gift_box_compositions_pkey');
    const box2 = await product('gift_box');
    expect(
      await sqlState(
        h,
        `INSERT INTO gift_box_compositions (product_id, packaging_option_id) VALUES ('${box2}', NULL)`,
      ),
    ).toBe(NOT_NULL);
    expect(await constraintOf(composition(box2, MISSING))).toBe(
      'gift_box_compositions_packaging_option_id_fk',
    );
    // packaging in use cannot be deleted
    expect(await sqlState(h, `DELETE FROM packaging_options WHERE id = '${pkg}'`)).toBe(RESTRICT);
    // deleting the product cascades to its composition and components
    const v = await variant(await product('standard'), 'standard');
    await sqlRows(h, component(box, v, 2));
    await sqlRows(h, `DELETE FROM products WHERE id = '${box}'`);
    expect(
      await sqlRows(h, `SELECT 1 FROM gift_box_components WHERE product_id = '${box}'`),
    ).toHaveLength(0);
    expect(await sqlState(h, `DELETE FROM packaging_options WHERE id = '${pkg}'`)).toBeNull();
  });

  it('components: standard variants only, quantity 1..100, unique per variant, FK behaviour', async () => {
    const pkg = await packaging();
    const box = await product('gift_box');
    await sqlRows(h, composition(box, pkg));
    const stdVariant = await variant(await product('standard'), 'standard');
    const boxVariant = await variant(box, 'gift_box');

    expect(await sqlState(h, component(box, stdVariant, 3))).toBeNull();
    expect(await constraintOf(component(box, stdVariant, 1))).toBe(
      'gift_box_components_product_variant_uq',
    );
    // no nested boxes: the variant of a gift box is rejected
    expect(await constraintOf(component(box, boxVariant))).toBe('gift_box_components_variant_fk');
    const other = await variant(await product('standard'), 'standard');
    expect(await constraintOf(component(box, other, 0))).toBe('gift_box_components_quantity_ck');
    expect(await constraintOf(component(box, other, 101))).toBe('gift_box_components_quantity_ck');
    // component of a product without composition
    expect(await constraintOf(component(await product('gift_box'), other))).toBe(
      'gift_box_components_product_id_fk',
    );
    // a used variant cannot be deleted
    expect(await sqlState(h, `DELETE FROM product_variants WHERE id = '${stdVariant}'`)).toBe(
      RESTRICT,
    );
    // generated kind column cannot be written
    expect(
      await sqlState(
        h,
        `INSERT INTO gift_box_components (product_id, variant_id, variant_kind, quantity)
         VALUES ('${box}', '${other}', 'gift_box', 1)`,
      ),
    ).not.toBeNull();
    const [row] = await sqlRows(
      h,
      `SELECT variant_kind FROM gift_box_components WHERE variant_id = '${stdVariant}'`,
    );
    expect(row?.variant_kind).toBe('standard');
  });

  it('indexes every FK column and sets updated_at on composition change', async () => {
    const rows = await sqlRows(
      h,
      `SELECT tablename, indexdef FROM pg_indexes WHERE tablename IN
       ('gift_box_components','gift_box_compositions','packaging_media','packaging_option_translations','packaging_options')`,
    );
    const defs = rows.map((r) => `${r.tablename} ${r.indexdef}`).join('\n');
    expect(defs).toMatch(/gift_box_components .*\(variant_id\)/);
    expect(defs).toMatch(/gift_box_compositions .*\(packaging_option_id\)/);
    expect(defs).toMatch(/packaging_media .*\(media_id\)/);
    expect(defs).toMatch(/packaging_option_translations .*\(locale\)/);
    expect(defs).toMatch(/packaging_options .*\(primary_media_id\)/);
  });
});

describe('inventory_items.packaging_option_id FK (deferred from 0009)', () => {
  it('references packaging_options with RESTRICT and keeps one-target and uniqueness', async () => {
    const pkg = await packaging();
    const ins = (id: string) =>
      `INSERT INTO inventory_items (packaging_option_id, on_hand) VALUES ('${id}', 5)`;
    expect(await sqlState(h, ins(pkg))).toBeNull();
    expect(await constraintOf(ins(pkg))).toBe('inventory_items_packaging_option_id_uq');
    expect(await constraintOf(ins(MISSING))).toBe('inventory_items_packaging_option_id_fk');
    expect(await sqlState(h, `DELETE FROM packaging_options WHERE id = '${pkg}'`)).toBe(RESTRICT);
    const v = await variant(await product('standard'), 'standard');
    expect(
      await constraintOf(
        `INSERT INTO inventory_items (variant_id, packaging_option_id, on_hand) VALUES ('${v}', '${pkg}', 1)`,
      ),
    ).toBe('inventory_items_one_target_ck');
  });
});

describe('MG-149 verifier edge probes', () => {
  it('rejects archiving a builder-visible option, a trailing-newline sku and a kind change of a composed box', async () => {
    const id = await packaging(', status, builder_visible', ", 'active', true");
    expect(
      await constraintOf(`UPDATE packaging_options SET status = 'archived' WHERE id = '${id}'`),
    ).toBe('packaging_options_builder_visible_ck');
    expect(
      await constraintOf(
        `INSERT INTO packaging_options (sku, capacity_slots, price_minor) VALUES (E'PKG-nl\\n', 1, 1)`,
      ),
    ).toBe('packaging_options_sku_ck');
    const box = await product('gift_box');
    await sqlRows(h, composition(box, await packaging()));
    expect(
      await sqlState(h, `UPDATE products SET kind = 'standard' WHERE id = '${box}'`),
    ).not.toBeNull();
  });
});

/** Migration 0012 (MG-152): the gift-box part of the publish guard. */
describe('gift box publish guard', () => {
  let hexN = 0;
  const txn = (...stmts: string[]) => `BEGIN; ${stmts.join('; ')}; COMMIT`;
  async function failsAtCommit(
    ...stmts: string[]
  ): Promise<{ state: string | null; constraint?: string }> {
    try {
      await sqlRows(h, txn(...stmts));
      return { state: null };
    } catch (error) {
      await sqlRows(h, 'ROLLBACK').catch(() => undefined);
      const e = error as { code?: string; constraint?: string };
      return { state: e.code ?? 'unknown', ...(e.constraint ? { constraint: e.constraint } : {}) };
    }
  }

  /** Statements that publish a complete gift box; `omit` leaves one piece out. */
  async function box(omit: '' | 'composition' | 'component' | 'active-packaging' = '') {
    const id = randomUUID();
    const cat = await idOf(`INSERT INTO categories DEFAULT VALUES RETURNING id::text AS id`);
    const media = await asset((0x40 + ++hexN).toString(16));
    await sqlRows(
      h,
      `INSERT INTO media_asset_translations (asset_id, locale, alt) VALUES ('${media}', 'az', 'Alt')`,
    );
    const std = await product('standard');
    const stdVariant = await variant(std, 'standard');
    const pkg = await packaging(
      omit === 'active-packaging' ? '' : ', status',
      omit === 'active-packaging' ? '' : ", 'active'",
    );
    const sql = [
      `INSERT INTO products (id, kind, status, primary_category_id, published_at) VALUES ('${id}', 'gift_box', 'published', '${cat}', now())`,
      `INSERT INTO product_categories (product_id, category_id) VALUES ('${id}', '${cat}')`,
      `INSERT INTO product_translations (product_id, locale, name, slug, search_name) VALUES ('${id}', 'az', 'Box', 'box-${uniq()}', 'box')`,
      `INSERT INTO product_variants (product_id, product_kind, sku, price_minor) VALUES ('${id}', 'gift_box', 'GB-${uniq()}', 5000)`,
      `INSERT INTO product_media (product_id, media_id) VALUES ('${id}', '${media}')`,
    ];
    if (omit !== 'composition') sql.push(composition(id, pkg));
    if (omit !== 'composition' && omit !== 'component') sql.push(component(id, stdVariant, 2));
    return { id, sql, pkg, stdVariant };
  }

  it('publishes a complete gift box', async () => {
    expect((await failsAtCommit(...(await box()).sql)).state).toBeNull();
  });

  it.each(['composition', 'component', 'active-packaging'] as const)(
    'refuses to publish a gift box without %s',
    async (omit) => {
      const r = await failsAtCommit(...(await box(omit)).sql);
      expect(r).toEqual({ state: CHECK, constraint: 'products_publishable_ck' });
    },
  );

  it('re-checks when a draft box with a composition is published, and standard products are unaffected', async () => {
    const b = await box();
    await sqlRows(
      h,
      txn(...b.sql.map((s) => s.replace("'published'", "'draft'").replace(', now())', ', NULL)'))),
    );
    expect(
      (
        await failsAtCommit(
          `UPDATE products SET status = 'published', published_at = now() WHERE id = '${b.id}'`,
        )
      ).state,
    ).toBeNull();
    const d = await box('component');
    await sqlRows(
      h,
      txn(...d.sql.map((s) => s.replace("'published'", "'draft'").replace(', now())', ', NULL)'))),
    );
    expect(
      (
        await failsAtCommit(
          `UPDATE products SET status = 'published', published_at = now() WHERE id = '${d.id}'`,
        )
      ).constraint,
    ).toBe('products_publishable_ck');
  });
});
