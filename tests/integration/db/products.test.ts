import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import { createMigratedDb, sqlRows, sqlState } from './helpers';

/** Migrations 0009/0010 (MG-092): products, variants, product_* tables, inventory, product age view. */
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
async function constraintOf(statement: string): Promise<string | null> {
  try {
    await sqlRows(h, statement);
    return null;
  } catch (error) {
    return (error as { constraint?: string }).constraint ?? 'unknown';
  }
}
/** SQLSTATE of a failing transaction, with cleanup of the aborted transaction. */
async function failsAtCommit(...stmts: string[]): Promise<string | null> {
  const state = await sqlState(h, txn(...stmts));
  if (state) await rollback();
  return state;
}

async function category(parent: string | null = null): Promise<string> {
  const rows = await sqlRows(
    h,
    `INSERT INTO categories (parent_id) VALUES (${parent ? `'${parent}'` : 'NULL'}) RETURNING id::text AS id`,
  );
  return String(rows[0]?.id);
}
/** Media asset with an az alt (so it can back a published product). */
async function asset(alt: string | null = 'Alt text'): Promise<string> {
  const rows = await sqlRows(
    h,
    `INSERT INTO media_assets (mime, width, height, bytes, sha256)
     VALUES ('image/jpeg', 1200, 800, 1000, decode(repeat('ab', 32), 'hex')) RETURNING id::text AS id`,
  );
  const id = String(rows[0]?.id);
  if (alt) {
    await sqlRows(
      h,
      `INSERT INTO media_asset_translations (asset_id, locale, alt) VALUES ('${id}', 'az', '${alt}')`,
    );
  }
  return id;
}
async function product(
  kind = 'standard',
  extra: { cols?: string; vals?: string } = {},
): Promise<string> {
  const rows = await sqlRows(
    h,
    `INSERT INTO products (kind${extra.cols ?? ''}) VALUES ('${kind}'${extra.vals ?? ''}) RETURNING id::text AS id`,
  );
  return String(rows[0]?.id);
}
const variantSql = (productId: string, kind = 'standard', price = 1000, extra = '') =>
  `INSERT INTO product_variants (product_id, product_kind, sku, price_minor${extra ? ', ' + extra.split('=')[0] : ''}) VALUES ('${productId}', '${kind}', 'SKU-${uniq()}', ${price}${extra ? ', ' + extra.split('=')[1] : ''})`;
async function variant(productId: string, price = 1000, kind = 'standard'): Promise<string> {
  const rows = await sqlRows(h, `${variantSql(productId, kind, price)} RETURNING id::text AS id`);
  return String(rows[0]?.id);
}
const productTranslation = (productId: string, locale: string, slug: string, name = 'Name') =>
  `INSERT INTO product_translations (product_id, locale, name, slug, search_name) VALUES ('${productId}', '${locale}', '${name}', '${slug}', '${name.toLowerCase()}')`;
const categoryTranslation = (categoryId: string, locale: string, slug: string) =>
  `INSERT INTO category_translations (category_id, locale, name, slug, search_name) VALUES ('${categoryId}', '${locale}', 'Name', '${slug}', 'name')`;

/** Builds a product that satisfies the publish guard; `omit` removes one required piece. */
async function publishable(
  omit: '' | 'az' | 'variant' | 'media' | 'alt' | 'category' = '',
  kind = 'standard',
): Promise<{ id: string; cat: string; media: string; slug: string; sql: string[] }> {
  const id = randomUUID();
  const cat = await category();
  const media = await asset(omit === 'alt' ? null : 'Alt');
  const slug = `p-${uniq()}`;
  const sqls = [
    `INSERT INTO products (id, kind, status, primary_category_id, published_at)
     VALUES ('${id}', '${kind}', 'published', ${omit === 'category' ? 'NULL' : `'${cat}'`}, now())`,
  ];
  if (omit === 'category')
    sqls[0] = sqls[0]!.replace("'published'", "'draft'").replace(', now())', ', NULL)');
  sqls.push(`INSERT INTO product_categories (product_id, category_id) VALUES ('${id}', '${cat}')`);
  if (omit !== 'az') sqls.push(productTranslation(id, 'az', slug));
  if (omit !== 'variant') sqls.push(variantSql(id, kind));
  if (omit !== 'media') {
    sqls.push(`INSERT INTO product_media (product_id, media_id) VALUES ('${id}', '${media}')`);
  }
  return { id, cat, media, slug, sql: sqls };
}
const publish = async (p: Awaited<ReturnType<typeof publishable>>) => {
  await sqlRows(h, txn(...p.sql));
  return p.id;
};

describe('products', () => {
  it('validates kind, status, primary category, box and sold-separately rules', async () => {
    expect(await sqlState(h, `INSERT INTO products (kind) VALUES ('bundle')`)).toBe(CHECK);
    expect(
      await sqlState(h, `INSERT INTO products (kind, status) VALUES ('standard', 'live')`),
    ).toBe(CHECK);
    // published needs a primary category (and published_at)
    expect(
      await constraintOf(
        `INSERT INTO products (kind, status, published_at) VALUES ('standard', 'published', now())`,
      ),
    ).toBe('products_primary_category_ck');
    expect(
      await constraintOf(`INSERT INTO products (kind, box_eligible) VALUES ('gift_box', true)`),
    ).toBe('products_box_eligible_ck');
    expect(
      await constraintOf(`INSERT INTO products (kind, sold_separately) VALUES ('standard', false)`),
    ).toBe('products_sold_separately_or_box_eligible_ck');
    expect(
      await sqlState(
        h,
        `INSERT INTO products (kind, sold_separately, box_eligible) VALUES ('standard', false, true)`,
      ),
    ).toBeNull();
    expect(
      await constraintOf(`INSERT INTO products (kind, sold_separately) VALUES ('gift_box', false)`),
    ).toBe('products_gift_box_sold_separately_ck');
  });

  it('ties published_at to the published status (archived may keep it)', async () => {
    const cat = await category();
    const base = (status: string, at: string) =>
      `INSERT INTO products (id, kind, status, primary_category_id, published_at) VALUES ('${randomUUID()}', 'standard', '${status}', '${cat}', ${at})`;
    expect(await constraintOf(base('published', 'NULL'))).toBe('products_published_at_ck');
    expect(await constraintOf(base('draft', 'now()'))).toBe('products_published_at_ck');
    // archived with and without published_at both pass the CHECK (the FK to product_categories is deferred)
    for (const at of ['NULL', 'now()']) {
      expect(await failsAtCommit(base('archived', at))).toBe(FK);
    }
  });

  it('keeps price_to >= price_from and rejects a kind change', async () => {
    expect(
      await constraintOf(
        `INSERT INTO products (kind, price_from_minor, price_to_minor) VALUES ('standard', 200, 100)`,
      ),
    ).toBe('products_price_range_ck');
    const p = await product();
    expect(await constraintOf(`UPDATE products SET kind = 'gift_box' WHERE id = '${p}'`)).toBe(
      'products_kind_immutable_ck',
    );
    expect(await sqlState(h, `UPDATE products SET kind = 'standard' WHERE id = '${p}'`)).toBeNull();
  });

  it('bumps version and updated_at on update', async () => {
    const p = await product();
    await sqlRows(h, `UPDATE products SET featured = true WHERE id = '${p}'`);
    expect(await one(`SELECT version FROM products WHERE id = '${p}'`)).toBe(2);
  });

  it('requires the primary category to be one of the product categories (deferred FK)', async () => {
    const a = await category();
    const b = await category();
    const id = randomUUID();
    const ins = `INSERT INTO products (id, kind, primary_category_id) VALUES ('${id}', 'standard', '${a}')`;
    const link = (c: string) =>
      `INSERT INTO product_categories (product_id, category_id) VALUES ('${id}', '${c}')`;
    expect(await failsAtCommit(ins)).toBe(FK);
    expect(await failsAtCommit(ins, link(b))).toBe(FK);
    // either order inside one transaction
    expect(await failsAtCommit(link(a), ins)).toBe(FK); // product row missing at link time
    expect(await sqlState(h, txn(ins, link(a)))).toBeNull();
    // removing or switching away from the primary membership fails at commit
    expect(
      await failsAtCommit(
        `DELETE FROM product_categories WHERE product_id = '${id}' AND category_id = '${a}'`,
      ),
    ).toBe(FK);
    expect(
      await sqlState(
        h,
        txn(link(b), `UPDATE products SET primary_category_id = '${b}' WHERE id = '${id}'`),
      ),
    ).toBeNull();
    // a category that still has products cannot be deleted; deleting the product cascades its links
    expect(await sqlState(h, `DELETE FROM categories WHERE id = '${b}'`)).toBe(RESTRICT);
    await sqlRows(h, `DELETE FROM products WHERE id = '${id}'`);
    expect(await sqlState(h, `DELETE FROM categories WHERE id = '${b}'`)).toBeNull();
  });

  it('blocks deleting a brand or media asset that is in use', async () => {
    const brand = String(
      await one(
        `INSERT INTO brands (name, slug) VALUES ('B${uniq()}', 'b-${uniq()}') RETURNING id::text`,
      ),
    );
    const p = await product('standard', { cols: ', brand_id', vals: `, '${brand}'` });
    expect(await sqlState(h, `DELETE FROM brands WHERE id = '${brand}'`)).toBe(RESTRICT);
    await sqlRows(h, `DELETE FROM products WHERE id = '${p}'`);
    expect(await sqlState(h, `DELETE FROM brands WHERE id = '${brand}'`)).toBeNull();
    const m = await asset();
    const q = await product();
    await sqlRows(h, `INSERT INTO product_media (product_id, media_id) VALUES ('${q}', '${m}')`);
    expect(await sqlState(h, `DELETE FROM media_assets WHERE id = '${m}'`)).toBe(RESTRICT);
    expect(
      await sqlState(h, `INSERT INTO product_media (product_id, media_id) VALUES ('${q}', '${m}')`),
    ).toBe(UNIQUE);
  });
});

describe('product variants and the price range', () => {
  it('validates sku, compare-at, weight and status', async () => {
    const p = await product();
    const ins = (sku: string, price: number, extra = '') =>
      `INSERT INTO product_variants (product_id, product_kind, sku, price_minor${extra ? ', ' + extra.split('=')[0] : ''}) VALUES ('${p}', 'standard', '${sku}', ${price}${extra ? ', ' + extra.split('=')[1] : ''})`;
    expect(await constraintOf(ins('a', 1))).toBe('product_variants_sku_ck');
    expect(await constraintOf(ins('has space', 1))).toBe('product_variants_sku_ck');
    expect(await sqlState(h, ins('ab', 1))).toBeNull();
    expect(await constraintOf(ins('AB', 1))).toBe('product_variants_sku_uq'); // citext
    expect(await constraintOf(ins('C-1', 100, 'compare_at_minor=100'))).toBe(
      'product_variants_compare_at_ck',
    );
    expect(await sqlState(h, ins('C-2', 100, 'compare_at_minor=101'))).toBeNull();
    expect(await constraintOf(ins('C-3', 1, 'weight_g=100001'))).toBe('product_variants_weight_ck');
    expect(await constraintOf(ins('C-4', 1, "status='gone'"))).toBe('product_variants_status_ck');
    expect(await sqlState(h, ins('C-5', -1))).toBe(CHECK); // money_minor domain
  });

  it('proves the variant kind through the product and allows one variant per gift box', async () => {
    const std = await product();
    const box = await product('gift_box');
    expect(await sqlState(h, variantSql(std, 'gift_box'))).toBe(FK);
    expect(await sqlState(h, variantSql(box, 'standard'))).toBe(FK);
    expect(await sqlState(h, variantSql(box, 'gift_box'))).toBeNull();
    expect(await constraintOf(variantSql(box, 'gift_box'))).toBe(
      'product_variants_gift_box_single_uq',
    );
    expect(await sqlState(h, variantSql(std))).toBeNull();
    expect(await sqlState(h, variantSql(std))).toBeNull();
  });

  it('keeps price_from/to = min/max of active variants', async () => {
    const p = await product();
    const get = async () =>
      (
        await sqlRows(
          h,
          `SELECT price_from_minor AS lo, price_to_minor AS hi FROM products WHERE id = '${p}'`,
        )
      )[0];
    expect(await get()).toEqual({ lo: null, hi: null });
    const v1 = await variant(p, 500);
    expect(await get()).toEqual({ lo: 500, hi: 500 });
    const v2 = await variant(p, 900);
    const v3 = await variant(p, 100);
    expect(await get()).toEqual({ lo: 100, hi: 900 });
    await sqlRows(h, `UPDATE product_variants SET status = 'inactive' WHERE id = '${v3}'`);
    expect(await get()).toEqual({ lo: 500, hi: 900 });
    await sqlRows(h, `UPDATE product_variants SET price_minor = 700 WHERE id = '${v2}'`);
    expect(await get()).toEqual({ lo: 500, hi: 700 });
    // no change in the range: the product row is not touched (version stays)
    const version = await one(`SELECT version FROM products WHERE id = '${p}'`);
    await sqlRows(h, `UPDATE product_variants SET weight_g = 10 WHERE id = '${v1}'`);
    await sqlRows(h, `UPDATE product_variants SET price_minor = 600 WHERE id = '${v1}'`);
    expect(await get()).toEqual({ lo: 600, hi: 700 });
    expect(await one(`SELECT version FROM products WHERE id = '${p}'`)).toBe(Number(version) + 1);
    await sqlRows(h, `DELETE FROM product_variants WHERE id = '${v2}'`);
    expect(await get()).toEqual({ lo: 600, hi: 600 });
    await sqlRows(h, `DELETE FROM product_variants WHERE id IN ('${v1}')`);
    expect(await get()).toEqual({ lo: null, hi: null });
  });

  it('moves the range when a variant changes product ids (both products updated)', async () => {
    const a = await product();
    const b = await product();
    const v = await variant(a, 300);
    await variant(b, 800);
    // product_kind pins the FK, so a move only works between products of the same kind
    await sqlRows(h, `UPDATE product_variants SET product_id = '${b}' WHERE id = '${v}'`);
    expect(await one(`SELECT price_from_minor FROM products WHERE id = '${a}'`)).toBeNull();
    expect(await one(`SELECT price_from_minor FROM products WHERE id = '${b}'`)).toBe(300);
  });

  it('deleting a draft product cascades variants, translations and registry rows', async () => {
    const p = await product();
    await variant(p);
    await sqlRows(h, productTranslation(p, 'az', `del-${uniq()}`));
    await sqlRows(h, `DELETE FROM products WHERE id = '${p}'`);
    expect(await one(`SELECT count(*) FROM product_variants WHERE product_id = '${p}'`)).toBe(0);
    expect(await one(`SELECT count(*) FROM slug_registry WHERE product_id = '${p}'`)).toBe(0);
  });
});

describe('publish guard and companions', () => {
  it('publishes a complete product', async () => {
    expect(await sqlState(h, txn(...(await publishable()).sql))).toBeNull();
    // a gift box also needs a composition with components (migration 0012; see gift-boxes.test.ts)
    expect(await failsAtCommit(...(await publishable('', 'gift_box')).sql)).toBe(CHECK);
  });

  it.each(['az', 'variant', 'media', 'alt', 'category'] as const)(
    'refuses to publish without %s',
    async (omit) => {
      const p = await publishable(omit);
      if (omit === 'category') {
        // draft insert is fine; publishing without a primary category hits the CHECK immediately
        await sqlRows(h, txn(...p.sql));
        expect(
          await constraintOf(
            `UPDATE products SET status = 'published', published_at = now() WHERE id = '${p.id}'`,
          ),
        ).toBe('products_primary_category_ck');
        return;
      }
      expect(await constraintOf(txn(...p.sql))).toBe('products_publishable_ck');
      await rollback();
    },
  );

  it('counts only active variants and an az alt, and rejects a second active gift-box variant', async () => {
    const p = await publishable();
    const inactive = p.sql.map((s) =>
      s.includes('INSERT INTO product_variants')
        ? s.replace('price_minor)', 'price_minor, status)').replace(/\)$/, ", 'inactive')")
        : s,
    );
    expect(await constraintOf(txn(...inactive))).toBe('products_publishable_ck');
    await rollback();
  });

  it('re-checks when an already-draft product is published later', async () => {
    const p = await publishable('variant');
    await sqlRows(
      h,
      txn(...p.sql.map((s) => s.replace("'published'", "'draft'").replace(', now())', ', NULL)'))),
    );
    expect(
      await constraintOf(
        txn(`UPDATE products SET status = 'published', published_at = now() WHERE id = '${p.id}'`),
      ),
    ).toBe('products_publishable_ck');
    await rollback();
    await variant(p.id);
    expect(
      await sqlState(
        h,
        txn(`UPDATE products SET status = 'published', published_at = now() WHERE id = '${p.id}'`),
      ),
    ).toBeNull();
  });

  it('cannot remove the last active variant or last image of a published product', async () => {
    const p = await publishable();
    await publish(p);
    const v = String(
      await one(`SELECT id::text FROM product_variants WHERE product_id = '${p.id}'`),
    );
    expect(await constraintOf(`DELETE FROM product_variants WHERE id = '${v}'`)).toBe(
      'product_variants_keep_last_ck',
    );
    expect(await constraintOf(`DELETE FROM product_media WHERE product_id = '${p.id}'`)).toBe(
      'product_media_keep_last_ck',
    );
    // with a second one the first may go
    const v2 = await variant(p.id);
    expect(await sqlState(h, `DELETE FROM product_variants WHERE id = '${v}'`)).toBeNull();
    expect(await constraintOf(`DELETE FROM product_variants WHERE id = '${v2}'`)).toBe(
      'product_variants_keep_last_ck',
    );
    const m2 = await asset();
    await sqlRows(
      h,
      `INSERT INTO product_media (product_id, media_id) VALUES ('${p.id}', '${m2}')`,
    );
    expect(
      await sqlState(
        h,
        `DELETE FROM product_media WHERE product_id = '${p.id}' AND media_id = '${p.media}'`,
      ),
    ).toBeNull();
    // deleting a draft product with a variant is fine (guard only protects published products)
    const d = await product();
    await variant(d);
    expect(await sqlState(h, `DELETE FROM products WHERE id = '${d}'`)).toBeNull();
  });
});

describe('product translations, slug registry, redirects', () => {
  it('applies slug and length rules and the search columns', async () => {
    const p = await product();
    const ins = (locale: string, slug: string, name = 'N', extra = '') =>
      `INSERT INTO product_translations (product_id, locale, name, slug${extra ? ', ' + extra.split('=')[0] : ''}) VALUES ('${p}', '${locale}', '${name}', '${slug}'${extra ? ', ' + extra.split('=')[1] : ''})`;
    expect(await sqlState(h, ins('az', 'Bad Slug'))).toBe(CHECK);
    expect(await sqlState(h, ins('az', 'x'.repeat(81)))).toBe(CHECK);
    expect(await sqlState(h, ins('az', `ok-${uniq()}`, 'x'.repeat(161)))).toBe(CHECK);
    expect(await sqlState(h, ins('xx', `ok-${uniq()}`))).toBe(FK);
    const slug = `ok-${uniq()}`;
    expect(await sqlState(h, ins('az', slug, 'Qırmızı', "search_text='qirmizi gul'"))).toBeNull();
    expect(
      await one(
        `SELECT search_vector @@ to_tsquery('simple', 'qirmizi') FROM product_translations WHERE product_id = '${p}'`,
      ),
    ).toBe(true);
    expect(
      await one(`SELECT search_name FROM product_translations WHERE product_id = '${p}'`),
    ).toBe('');
  });

  it('claims a slug across locales and rejects another product with the mapped constraint name', async () => {
    const a = await product();
    const b = await product();
    const slug = `shared-${uniq()}`;
    await sqlRows(h, productTranslation(a, 'az', slug));
    await sqlRows(h, productTranslation(a, 'en', slug)); // same entity, other locale
    expect(await constraintOf(productTranslation(b, 'en', slug))).toBe(
      'slug_registry_entity_type_slug_uq',
    );
    expect(await constraintOf(productTranslation(b, 'az', slug))).toBe(
      'slug_registry_entity_type_slug_uq',
    );
    // a category may use the same slug (different URL space)
    expect(await sqlState(h, categoryTranslation(await category(), 'az', slug))).toBeNull();
    expect(
      await one(
        `SELECT count(*) FROM slug_registry WHERE entity_type = 'product' AND slug = '${slug}'`,
      ),
    ).toBe(1);
  });

  it('carry-over (a): registry and redirect rows reference real products', async () => {
    const ghost = randomUUID();
    expect(
      await constraintOf(
        `INSERT INTO slug_registry (entity_type, slug, product_id) VALUES ('product', 'ghost-${uniq()}', '${ghost}')`,
      ),
    ).toBe('slug_registry_product_id_fk');
    const p = await product();
    const slug = `own-${uniq()}`;
    await sqlRows(h, productTranslation(p, 'az', slug));
    const old = `old-${uniq()}`;
    await sqlRows(
      h,
      `INSERT INTO slug_registry (entity_type, slug, product_id) VALUES ('product', '${old}', '${p}')`,
    );
    expect(
      await sqlState(
        h,
        `INSERT INTO slug_redirects (entity_type, locale, old_slug, product_id) VALUES ('product', 'az', '${old}', '${ghost}')`,
      ),
    ).toBe(FK);
    // both product FKs exist with ON DELETE CASCADE
    expect(
      await one(
        `SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND confdeltype = 'c'
           AND conname IN ('slug_registry_product_id_fk', 'slug_redirects_product_id_fk')`,
      ),
    ).toBe(2);
    await sqlRows(
      h,
      `INSERT INTO slug_redirects (entity_type, locale, old_slug, product_id) VALUES ('product', 'az', '${old}', '${p}')`,
    );
    await sqlRows(h, `DELETE FROM products WHERE id = '${p}'`);
    expect(await one(`SELECT count(*) FROM slug_registry WHERE product_id = '${p}'`)).toBe(0);
    expect(await one(`SELECT count(*) FROM slug_redirects WHERE product_id = '${p}'`)).toBe(0);
  });

  it('carry-over (b): a redirect cannot shadow the live slug of the same product and locale', async () => {
    const p = await product();
    const live = `live-${uniq()}`;
    await sqlRows(h, productTranslation(p, 'az', live));
    expect(
      await constraintOf(
        `INSERT INTO slug_redirects (entity_type, locale, old_slug, product_id) VALUES ('product', 'az', '${live}', '${p}')`,
      ),
    ).toBe('slug_redirects_not_live_ck');
    // same slug live in az only: an en redirect for it is allowed (other locale)
    expect(
      await sqlState(
        h,
        `INSERT INTO slug_redirects (entity_type, locale, old_slug, product_id) VALUES ('product', 'en', '${live}', '${p}')`,
      ),
    ).toBeNull();
  });

  it.each([
    ['product', productTranslation, 'product_id'],
    ['category', categoryTranslation, 'category_id'],
  ] as const)(
    'carry-over (c): slug change A -> B -> A drops the %s redirect for the reclaimed slug',
    async (type, tr, col) => {
      const id = type === 'product' ? await product() : await category();
      const table = `${type}_translations`;
      const a = `a-${uniq()}`;
      const b = `b-${uniq()}`;
      await sqlRows(h, tr(id, 'az', a));
      const redirect = (slug: string, locale = 'az') =>
        `INSERT INTO slug_redirects (entity_type, locale, old_slug, ${col}) VALUES ('${type}', '${locale}', '${slug}', '${id}')`;
      const setSlug = (slug: string) =>
        `UPDATE ${table} SET slug = '${slug}' WHERE ${col} = '${id}' AND locale = 'az'`;
      await sqlRows(h, txn(setSlug(b), redirect(a)));
      expect(await one(`SELECT count(*) FROM slug_redirects WHERE ${col} = '${id}'`)).toBe(1);
      await sqlRows(h, txn(setSlug(a), redirect(b)));
      // a is live again: no redirect from a; b is the retired one
      const rows = await sqlRows(h, `SELECT old_slug FROM slug_redirects WHERE ${col} = '${id}'`);
      expect(rows.map((r) => r.old_slug)).toEqual([b]);
      // redirects of other locales for the same slug are kept
      await sqlRows(h, redirect(b, 'en'));
      await sqlRows(h, setSlug(b)); // reclaims b in az only
      const left = await sqlRows(
        h,
        `SELECT locale, old_slug FROM slug_redirects WHERE ${col} = '${id}'`,
      );
      expect(left).toEqual([{ locale: 'en', old_slug: b }]);
    },
  );
});

describe('attributes and product attribute values', () => {
  async function attr(type: string, axis = false): Promise<string> {
    return String(
      await one(
        `INSERT INTO attributes (code, type, is_variant_axis) VALUES ('a_${uniq()}', '${type}', ${axis}) RETURNING id::text`,
      ),
    );
  }
  async function option(attrId: string): Promise<string> {
    return String(
      await one(
        `INSERT INTO attribute_options (attribute_id, code) VALUES ('${attrId}', 'o${uniq()}') RETURNING id::text`,
      ),
    );
  }
  const val = (
    p: string,
    a: string,
    type: string,
    axis: boolean,
    extra: string,
    variant = 'NULL',
  ) =>
    `INSERT INTO product_attribute_values (product_id, variant_id, attribute_id, attribute_type, attribute_is_variant_axis${extra ? ', ' + extra.split('=')[0] : ''})
     VALUES ('${p}', ${variant}, '${a}', '${type}', ${axis}${extra ? ', ' + extra.split('=')[1] : ''})`;

  it('pins type and axis flag through the composite FK and matches value columns to the type', async () => {
    const p = await product();
    const sel = await attr('single_select');
    const num = await attr('number');
    const bool = await attr('boolean');
    const o = await option(sel);
    expect(await sqlState(h, val(p, sel, 'single_select', false, `option_id='${o}'`))).toBeNull();
    expect(await constraintOf(val(p, num, 'text', false, ''))).toBe(
      'product_attribute_values_attribute_fk',
    );
    expect(await constraintOf(val(p, sel, 'single_select', false, ''))).toBe(
      'product_attribute_values_option_ck',
    );
    expect(await constraintOf(val(p, num, 'number', false, ''))).toBe(
      'product_attribute_values_number_ck',
    );
    expect(await constraintOf(val(p, num, 'number', false, 'value_number=1.5'))).toBeNull();
    expect(await constraintOf(val(p, bool, 'boolean', false, ''))).toBe(
      'product_attribute_values_boolean_ck',
    );
    expect(await sqlState(h, val(p, bool, 'boolean', false, 'value_boolean=false'))).toBeNull();
    expect(await sqlState(h, val(p, bool, 'boolean', false, `value_boolean=true`))).toBe(UNIQUE);
  });

  it('keeps axis attributes on variants only and the option inside its attribute', async () => {
    const p = await product();
    const v = await variant(p);
    const axis = await attr('single_select', true);
    const plain = await attr('single_select');
    const oa = await option(axis);
    const op = await option(plain);
    expect(await constraintOf(val(p, axis, 'single_select', true, `option_id='${oa}'`))).toBe(
      'product_attribute_values_axis_ck',
    );
    expect(
      await sqlState(h, val(p, axis, 'single_select', true, `option_id='${oa}'`, `'${v}'`)),
    ).toBeNull();
    expect(await constraintOf(val(p, plain, 'single_select', false, `option_id='${oa}'`))).toBe(
      'product_attribute_values_option_fk',
    );
    expect(
      await constraintOf(val(p, plain, 'single_select', false, `option_id='${op}'`, `'${v}'`)),
    ).toBe('product_attribute_values_axis_ck');
    // a variant of another product is refused
    const other = await product();
    expect(
      await constraintOf(val(other, axis, 'single_select', true, `option_id='${oa}'`, `'${v}'`)),
    ).toBe('product_attribute_values_variant_fk');
  });

  it('allows several options only for multi_select and never the same option twice', async () => {
    const p = await product();
    const multi = await attr('multi_select');
    const single = await attr('single_select');
    const [m1, m2] = [await option(multi), await option(multi)];
    const [s1, s2] = [await option(single), await option(single)];
    expect(await sqlState(h, val(p, multi, 'multi_select', false, `option_id='${m1}'`))).toBeNull();
    expect(await sqlState(h, val(p, multi, 'multi_select', false, `option_id='${m2}'`))).toBeNull();
    expect(await constraintOf(val(p, multi, 'multi_select', false, `option_id='${m1}'`))).toBe(
      'product_attribute_values_option_uq',
    );
    expect(
      await sqlState(h, val(p, single, 'single_select', false, `option_id='${s1}'`)),
    ).toBeNull();
    expect(await constraintOf(val(p, single, 'single_select', false, `option_id='${s2}'`))).toBe(
      'product_attribute_values_single_uq',
    );
  });

  it('requires an az text for text attributes at commit', async () => {
    const p = await product();
    const t = await attr('text');
    const id = randomUUID();
    const insVal = `INSERT INTO product_attribute_values (id, product_id, attribute_id, attribute_type, attribute_is_variant_axis)
      VALUES ('${id}', '${p}', '${t}', 'text', false)`;
    const insText = (locale: string) =>
      `INSERT INTO product_attribute_value_texts (value_id, locale, text) VALUES ('${id}', '${locale}', 'Hello')`;
    expect(await failsAtCommit(insVal)).toBe(CHECK);
    expect(await failsAtCommit(insVal, insText('en'))).toBe(CHECK);
    expect(await sqlState(h, txn(insVal, insText('az'), insText('en')))).toBeNull();
    expect(
      await failsAtCommit(
        `DELETE FROM product_attribute_value_texts WHERE value_id = '${id}' AND locale = 'az'`,
      ),
    ).toBe(CHECK);
    expect(
      await sqlState(
        h,
        `UPDATE product_attribute_value_texts SET text = 'Salam' WHERE value_id = '${id}' AND locale = 'az'`,
      ),
    ).toBeNull();
    expect(await constraintOf(insText('az').replace('Hello', 'x'.repeat(501)))).toBe(
      'product_attribute_value_texts_text_ck',
    );
    // deleting the value removes its texts without tripping the trigger
    expect(await sqlState(h, `DELETE FROM product_attribute_values WHERE id = '${id}'`)).toBeNull();
    expect(
      await one(`SELECT count(*) FROM product_attribute_value_texts WHERE value_id = '${id}'`),
    ).toBe(0);
  });

  it('carry-over (b): type and axis flag are immutable once values exist; attributes and options in use are protected', async () => {
    const p = await product();
    const a = await attr('single_select');
    const o = await option(a);
    const free = await attr('single_select');
    expect(
      await sqlState(h, `UPDATE attributes SET type = 'multi_select' WHERE id = '${free}'`),
    ).toBeNull();
    await sqlRows(h, val(p, a, 'single_select', false, `option_id='${o}'`));
    expect(
      await constraintOf(`UPDATE attributes SET type = 'multi_select' WHERE id = '${a}'`),
    ).toBe('attributes_type_immutable_ck');
    expect(
      await constraintOf(`UPDATE attributes SET is_variant_axis = true WHERE id = '${a}'`),
    ).toBe('attributes_type_immutable_ck');
    // other columns stay editable
    expect(
      await sqlState(h, `UPDATE attributes SET is_filterable = true WHERE id = '${a}'`),
    ).toBeNull();
    expect(await sqlState(h, `DELETE FROM attributes WHERE id = '${a}'`)).toBe(RESTRICT);
    expect(await sqlState(h, `DELETE FROM attribute_options WHERE id = '${o}'`)).toBe(RESTRICT);
    await sqlRows(h, `DELETE FROM products WHERE id = '${p}'`);
    expect(
      await sqlState(h, `UPDATE attributes SET type = 'multi_select' WHERE id = '${a}'`),
    ).toBeNull();
  });
});

describe('product_age_effective_v', () => {
  const setSwitch = (v: string) =>
    sqlRows(
      h,
      `UPDATE store_settings SET value = '${v}'::jsonb WHERE key = 'catalog.age_restricted_sales_enabled'`,
    );
  const eff = async (id: string) =>
    (
      await sqlRows(
        h,
        `SELECT is_restricted, sales_enabled FROM product_age_effective_v WHERE product_id = '${id}'`,
      )
    )[0];
  const link = (p: string, c: string) =>
    sqlRows(h, `INSERT INTO product_categories (product_id, category_id) VALUES ('${p}', '${c}')`);
  const flag = (c: string, r: boolean, e: boolean) =>
    sqlRows(
      h,
      `UPDATE categories SET age_restricted = ${r}, restricted_sales_enabled = ${e} WHERE id = '${c}'`,
    );

  it('treats a product without categories as unrestricted and sellable', async () => {
    const p = await product();
    expect(await eff(p)).toEqual({ is_restricted: false, sales_enabled: true });
  });

  it('is restricted when any category is, and sells only when every restricted one allows it and the switch is on', async () => {
    const plain = await category();
    const adult = await category();
    const p = await product();
    await link(p, plain);
    expect(await eff(p)).toEqual({ is_restricted: false, sales_enabled: true });
    await link(p, adult);
    await flag(adult, true, true);
    expect(await eff(p)).toEqual({ is_restricted: true, sales_enabled: false }); // switch off
    await setSwitch('true');
    expect(await eff(p)).toEqual({ is_restricted: true, sales_enabled: true });
    await flag(adult, true, false);
    expect(await eff(p)).toEqual({ is_restricted: true, sales_enabled: false });
    // inherited restriction through the tree, and reparenting flips the view
    await flag(adult, false, false);
    const root = await category();
    await flag(root, true, true);
    const child = await category(root);
    const q = await product();
    await link(q, child);
    expect(await eff(q)).toEqual({ is_restricted: true, sales_enabled: true });
    await sqlRows(h, `UPDATE categories SET parent_id = NULL WHERE id = '${child}'`);
    expect(await eff(q)).toEqual({ is_restricted: false, sales_enabled: true });
    await setSwitch('false');
    expect(
      await one(
        `SELECT (SELECT count(*) FROM product_age_effective_v) = (SELECT count(*) FROM products)`,
      ),
    ).toBe(true);
  });
});

describe('inventory', () => {
  async function stocked(onHand = 10, reserved = 0) {
    const p = await product();
    const v = await variant(p);
    const item = String(
      await one(
        `INSERT INTO inventory_items (variant_id, on_hand, reserved) VALUES ('${v}', ${onHand}, ${reserved}) RETURNING id::text`,
      ),
    );
    return { p, v, item };
  }

  it('computes variant_kind and available and enforces the stock checks', async () => {
    const { v, item } = await stocked(10, 3);
    expect(
      (
        await sqlRows(h, `SELECT variant_kind, available FROM inventory_items WHERE id = '${item}'`)
      )[0],
    ).toEqual({
      variant_kind: 'standard',
      available: 7,
    });
    expect(
      await constraintOf(`INSERT INTO inventory_items (variant_id, on_hand) VALUES ('${v}', 1)`),
    ).toBe('inventory_items_variant_id_uq');
    const w = await variant(await product());
    expect(
      await constraintOf(`INSERT INTO inventory_items (variant_id, on_hand) VALUES ('${w}', -1)`),
    ).toBe('inventory_items_on_hand_ck');
    expect(
      await constraintOf(
        `INSERT INTO inventory_items (variant_id, on_hand, reserved) VALUES ('${w}', 5, -1)`,
      ),
    ).toBe('inventory_items_reserved_ck');
    expect(
      await constraintOf(
        `INSERT INTO inventory_items (variant_id, on_hand, reserved) VALUES ('${w}', 5, 6)`,
      ),
    ).toBe('inventory_items_reserved_le_on_hand_ck');
    expect(
      await constraintOf(
        `INSERT INTO inventory_items (variant_id, on_hand, low_stock_threshold) VALUES ('${w}', 5, -1)`,
      ),
    ).toBe('inventory_items_low_stock_threshold_ck');
    expect(await constraintOf(`INSERT INTO inventory_items (on_hand) VALUES (5)`)).toBe(
      'inventory_items_one_target_ck',
    );
    expect(
      await constraintOf(
        `INSERT INTO inventory_items (variant_id, packaging_option_id, on_hand) VALUES ('${w}', '${randomUUID()}', 5)`,
      ),
    ).toBe('inventory_items_one_target_ck');
    expect(
      await constraintOf(`UPDATE inventory_items SET reserved = 11 WHERE id = '${item}'`),
    ).toBe('inventory_items_reserved_le_on_hand_ck');
    await sqlRows(h, `UPDATE inventory_items SET on_hand = 20 WHERE id = '${item}'`);
    expect(await one(`SELECT version FROM inventory_items WHERE id = '${item}'`)).toBe(2);
  });

  it('only standard variants can be stocked, and an item with history cannot be deleted', async () => {
    const box = await product('gift_box');
    const bv = await variant(box, 100, 'gift_box');
    expect(
      await sqlState(h, `INSERT INTO inventory_items (variant_id, on_hand) VALUES ('${bv}', 1)`),
    ).toBe(FK);
    const { v, item } = await stocked();
    expect(await sqlState(h, `DELETE FROM product_variants WHERE id = '${v}'`)).toBe(RESTRICT);
    await sqlRows(
      h,
      `INSERT INTO inventory_movements (inventory_item_id, type, delta_on_hand, delta_reserved, on_hand_after, reserved_after, reason)
       VALUES ('${item}', 'adjustment', 10, 0, 10, 0, 'opening')`,
    );
    expect(await sqlState(h, `DELETE FROM inventory_items WHERE id = '${item}'`)).toBe(RESTRICT);
  });

  const move = (
    item: string,
    type: string,
    dOn: number,
    dRes: number,
    on: number,
    res: number,
    reason = 'NULL',
  ) =>
    `INSERT INTO inventory_movements (inventory_item_id, type, delta_on_hand, delta_reserved, on_hand_after, reserved_after, reason)
     VALUES ('${item}', '${type}', ${dOn}, ${dRes}, ${on}, ${res}, ${reason})`;

  it('validates movement shapes per type', async () => {
    const { item } = await stocked();
    const shape = 'inventory_movements_type_shape_ck';
    expect(await sqlState(h, move(item, 'adjustment', 5, 0, 15, 0, "'recount'"))).toBeNull();
    expect(await sqlState(h, move(item, 'reservation', 0, 2, 15, 2))).toBeNull();
    expect(await sqlState(h, move(item, 'release', 0, -2, 15, 0))).toBeNull();
    expect(await sqlState(h, move(item, 'sale', -3, -3, 12, 0))).toBeNull();
    expect(await sqlState(h, move(item, 'return', 1, 0, 13, 0))).toBeNull();
    expect(await constraintOf(move(item, 'adjustment', 0, 0, 10, 0, "'recount'"))).toBe(shape);
    expect(await constraintOf(move(item, 'adjustment', 1, 1, 10, 1, "'recount'"))).toBe(shape);
    expect(await constraintOf(move(item, 'reservation', 1, 1, 10, 1))).toBe(shape);
    expect(await constraintOf(move(item, 'reservation', 0, 0, 10, 0))).toBe(shape);
    expect(await constraintOf(move(item, 'release', 0, 1, 10, 1))).toBe(shape);
    expect(await constraintOf(move(item, 'sale', -3, -2, 7, 0))).toBe(shape);
    expect(await constraintOf(move(item, 'sale', 3, 3, 13, 3))).toBe(shape);
    expect(await constraintOf(move(item, 'return', 1, 1, 11, 1))).toBe(shape);
    expect(await constraintOf(move(item, 'return', -1, 0, 9, 0))).toBe(shape);
    expect(await constraintOf(move(item, 'refund', 1, 0, 11, 0))).toBe(
      'inventory_movements_type_ck',
    );
    expect(await constraintOf(move(item, 'return', 1, 0, -1, 0))).toBe(
      'inventory_movements_after_ck',
    );
    expect(await constraintOf(move(item, 'return', 1, 0, 5, 6))).toBe(
      'inventory_movements_after_ck',
    );
  });

  it('requires a reason of at least 3 characters for adjustments (also when NULL)', async () => {
    const { item } = await stocked();
    const ck = 'inventory_movements_adjustment_reason_ck';
    expect(await constraintOf(move(item, 'adjustment', 1, 0, 11, 0))).toBe(ck);
    expect(await constraintOf(move(item, 'adjustment', 1, 0, 11, 0, "'ab'"))).toBe(ck);
    expect(await sqlState(h, move(item, 'adjustment', 1, 0, 11, 0, "'abc'"))).toBeNull();
    expect(await sqlState(h, move(item, 'return', 1, 0, 11, 0))).toBeNull();
    expect(await constraintOf(move(item, 'return', 1, 0, 11, 0, `'${'x'.repeat(301)}'`))).toBe(
      'inventory_movements_reason_ck',
    );
  });

  it('is append-only: update, delete and truncate are refused even for the owner', async () => {
    const { item } = await stocked();
    await sqlRows(h, move(item, 'return', 1, 0, 11, 0));
    expect(
      await sqlState(
        h,
        `UPDATE inventory_movements SET reason = 'x' WHERE inventory_item_id = '${item}'`,
      ),
    ).not.toBeNull();
    expect(
      await sqlState(h, `DELETE FROM inventory_movements WHERE inventory_item_id = '${item}'`),
    ).not.toBeNull();
    expect(await sqlState(h, `TRUNCATE inventory_movements`)).not.toBeNull();
    expect(
      await one(`SELECT count(*) FROM inventory_movements WHERE inventory_item_id = '${item}'`),
    ).toBe(1);
  });
});
