import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadPromoPricer } from '@/server/catalog-public/promo-price';
import { sqlRows } from '../db/helpers';
import {
  createPublicEnv,
  getDetail,
  listOk,
  seedCategory,
  seedProduct,
  type PublicEnv,
} from './helpers';

/** Automatic product/category promotion prices on listing and PDP. Synthetic data only. */
let e: PublicEnv;
beforeAll(async () => {
  e = await createPublicEnv();
});
afterAll(async () => {
  await e.close();
});
beforeEach(async () => {
  await sqlRows(e.c.env.handle, 'DELETE FROM coupons');
  await sqlRows(e.c.env.handle, 'DELETE FROM promotions');
});

const sql = (q: string) => sqlRows(e.c.env.handle, q);

async function promo(o: {
  kind: string;
  value: number;
  name?: string;
  status?: string;
  auto?: boolean;
  starts?: string;
  ends?: string | null;
  product?: string;
  category?: string;
  coupon?: string;
}): Promise<string> {
  const rows = await sql(
    `INSERT INTO promotions (name, kind, value, starts_at, ends_at, status, is_automatic)
     VALUES ('${o.name ?? 'Promo'}', '${o.kind}', ${o.value}, ${o.starts ?? "now() - interval '1 hour'"},
       ${o.ends === undefined ? 'NULL' : o.ends}, '${o.status ?? 'active'}', ${o.auto ?? true})
     RETURNING id::text AS id`,
  );
  const id = String(rows[0]?.id);
  if (o.product)
    await sql(
      `INSERT INTO promotion_targets (promotion_id, product_id) VALUES ('${id}', '${o.product}')`,
    );
  if (o.category)
    await sql(
      `INSERT INTO promotion_targets (promotion_id, category_id) VALUES ('${id}', '${o.category}')`,
    );
  if (o.coupon)
    await sql(
      `INSERT INTO coupons (promotion_id, code, status) VALUES ('${id}', '${o.coupon}', 'active')`,
    );
  return id;
}

async function setup(price = 10000) {
  const cat = await seedCategory(e);
  const p = await seedProduct(e, { categoryId: cat.id, priceMinor: price, stock: 5 });
  return { cat, p };
}

const itemOf = async (catId: string, id: string) =>
  (
    await listOk(
      e,
      `category=${(await sql(`SELECT slug FROM category_translations WHERE category_id='${catId}' AND locale='az'`))[0]?.slug}`,
    )
  ).items.find((i) => i.id === id) as unknown as {
    discountedPrice: { amountMinor: number } | null;
    promotionLabel: string | null;
    priceFrom: { amountMinor: number };
  };

const detail = async (slug: string) =>
  (await (await getDetail(e, slug)).json()) as {
    variants: {
      discountedPrice: { amountMinor: number } | null;
      promotionLabel: string | null;
    }[];
  };

describe('promotion prices in the public catalog', () => {
  it('product-targeted percent shows on listing and PDP; non-targeted none', async () => {
    const { cat, p } = await setup(10000);
    const other = await seedProduct(e, { categoryId: cat.id, priceMinor: 5000, stock: 5 });
    await promo({ kind: 'product_percent', value: 2500, name: 'Qış', product: p.id });
    const it1 = await itemOf(cat.id, p.id);
    expect(it1.discountedPrice?.amountMinor).toBe(7500);
    expect(it1.promotionLabel).toBe('Qış');
    expect(it1.priceFrom.amountMinor).toBe(10000);
    expect((await itemOf(cat.id, other.id)).discountedPrice).toBeNull();
    const d = await detail(p.translations.az?.slug ?? '');
    expect(d.variants[0]?.discountedPrice?.amountMinor).toBe(7500);
    expect(d.variants[0]?.promotionLabel).toBe('Qış');
  });

  it('category-targeted fixed shows; fixed never goes below zero', async () => {
    const { cat, p } = await setup(3000);
    await promo({ kind: 'product_fixed', value: 5000, category: cat.id });
    expect((await itemOf(cat.id, p.id)).discountedPrice?.amountMinor).toBe(0);
    await sql('DELETE FROM coupons');
    await sql('DELETE FROM promotions');
    await promo({ kind: 'product_fixed', value: 500, category: cat.id });
    expect((await itemOf(cat.id, p.id)).discountedPrice?.amountMinor).toBe(2500);
  });

  it.each([
    ['draft', { status: 'draft' }],
    ['archived', { status: 'archived' }],
    ['expired', { starts: "now() - interval '2 days'", ends: "now() - interval '1 hour'" }],
    ['not started', { starts: "now() + interval '1 day'" }],
    ['non-automatic', { auto: false }],
  ])('%s promotion shows nothing', async (_n, extra) => {
    const { cat, p } = await setup();
    await promo({ kind: 'product_percent', value: 1000, product: p.id, ...extra });
    expect((await itemOf(cat.id, p.id)).discountedPrice).toBeNull();
  });

  it('order-level, free-delivery and coupon promotions are never shown', async () => {
    const { cat, p } = await setup();
    await promo({ kind: 'order_percent', value: 1000 });
    await promo({ kind: 'order_fixed', value: 500 });
    await promo({ kind: 'free_delivery', value: 0 }).catch(() => undefined);
    await promo({
      kind: 'product_percent',
      value: 2000,
      product: p.id,
      auto: false,
      coupon: 'SAVE20',
    });
    const it1 = await itemOf(cat.id, p.id);
    expect(it1.discountedPrice).toBeNull();
    expect(it1.promotionLabel).toBeNull();
  });

  it('best of several promotions wins', async () => {
    const { cat, p } = await setup(10000);
    await promo({ kind: 'product_percent', value: 1000, name: 'A', product: p.id });
    await promo({ kind: 'product_fixed', value: 3000, name: 'B', category: cat.id });
    const it1 = await itemOf(cat.id, p.id);
    expect(it1.discountedPrice?.amountMinor).toBe(7000);
    expect(it1.promotionLabel).toBe('B');
  });

  it('query count does not grow with the number of products', async () => {
    const { cat, p } = await setup();
    const more = await Promise.all(
      [1, 2, 3, 4].map(() => seedProduct(e, { categoryId: cat.id, stock: 1 })),
    );
    await promo({ kind: 'product_percent', value: 1000, category: cat.id });
    const count = async (ids: string[]) => {
      let n = 0;
      const db = e.c.env.handle.db;
      const spy = new Proxy(db, {
        get(t, k, r) {
          if (k === 'select' || k === 'execute') n++;
          return Reflect.get(t, k, r) as unknown;
        },
      });
      await loadPromoPricer(spy, ids);
      return n;
    };
    expect(await count([p.id, ...more.map((m) => m.id)])).toBe(await count([p.id]));
  });
});
