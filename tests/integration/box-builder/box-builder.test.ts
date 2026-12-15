import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { packagingOptions, products } from '@/db/schema';
import { createBoxBuilderRoutes } from '@/lib/box-builder';
import { createMemoryLimiter } from '@/lib/box-builder/rate-limit';
import { hostReq, ORIGIN, post } from '../../helpers/http';
import { adminRequest } from '../../helpers/staff';
import {
  createPublicEnv,
  enableCategorySales,
  getList,
  listOk,
  restrictCategory,
  setGlobalSwitch,
  seedCategory,
  seedProduct,
  setProductStatus,
  uniq,
  type PublicEnv,
} from '../catalog-public/helpers';
import { adjustStock, patchProduct } from '../catalog-products/helpers';

let e: PublicEnv;
let routes: ReturnType<typeof createBoxBuilderRoutes>;
beforeAll(async () => {
  e = await createPublicEnv();
  routes = createBoxBuilderRoutes({
    deps: e.c.env.deps,
    limiter: createMemoryLimiter(10_000, 60_000),
  });
});
afterAll(async () => {
  await e.close();
});

const PKG = '/api/v1/box-builder/packaging';
const VALIDATE = '/api/v1/box-builder/validate';
let n = 0;
const sku = () => `BB-${++n}-${Math.random().toString(36).slice(2, 6)}`;

interface Err {
  path: string;
  code: string;
  [k: string]: unknown;
}
interface Result {
  valid: boolean;
  priceMinor: { packaging: number; items: number; total: number };
  errors: Err[];
}

async function makePackaging(
  o: { capacity?: number; price?: number; stock?: number; status?: string; visible?: boolean } = {},
) {
  const res = await e.c.env.packaging.packagingCreate(
    adminRequest('/api/v1/admin/packaging', {
      cookie: e.c.writer.cookie,
      body: {
        sku: sku(),
        capacitySlots: o.capacity ?? 4,
        priceMinor: o.price ?? 500,
        status: o.status ?? 'active',
        builderVisible: o.visible ?? true,
        translations: { az: { name: uniq('Qutu ') }, en: { name: uniq('Box ') } },
      },
    }),
  );
  if (res.status !== 201) throw new Error(`packaging ${res.status} ${await res.text()}`);
  const p = (await res.json()) as { id: string; stock: { itemId: string } };
  if ((o.stock ?? 20) > 0) await adjustStock(e.c, p.stock.itemId, o.stock ?? 20);
  return p.id;
}

let categoryId = '';
async function makeItem(
  o: { price?: number; stock?: number; boxEligible?: boolean; publish?: boolean } = {},
) {
  if (!categoryId) categoryId = (await seedCategory(e)).id;
  const p = await seedProduct(e, {
    categoryId,
    priceMinor: o.price ?? 1000,
    stock: o.stock ?? 10,
    boxEligible: o.boxEligible ?? true,
    soldSeparately: o.boxEligible === false ? true : false,
    ...(o.publish === false ? { publish: false } : {}),
  });
  const v = p.variants[0];
  if (!v) throw new Error('no variant');
  return { productId: p.id, variantId: v.id };
}

const call = (body: unknown, headers: Record<string, string> = {}) =>
  routes.validate(post(VALIDATE, body, headers));
async function check(body: unknown): Promise<Result> {
  const res = await call(body);
  if (res.status !== 200) throw new Error(`validate ${res.status} ${await res.text()}`);
  return (await res.json()) as Result;
}
const codes = (r: Result) => r.errors.map((x) => `${x.path}:${x.code}`);

describe('GET /box-builder/packaging', () => {
  it('lists only active, builder-visible packaging with price, capacity and availability', async () => {
    const ok = await makePackaging({ capacity: 6, price: 700, stock: 3 });
    const empty = await makePackaging({ stock: 0 });
    const hidden = await makePackaging();
    await e.c.env.handle.db
      .update(packagingOptions)
      .set({ builderVisible: false })
      .where(eq(packagingOptions.id, hidden));
    const draft = await makePackaging({ status: 'draft', visible: false });
    const res = await routes.packaging(hostReq(`${ORIGIN}${PKG}`));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: {
        id: string;
        capacitySlots: number;
        price: { amountMinor: number; currency: string };
        available: boolean;
        availableUnits: number;
        images: unknown[];
      }[];
    };
    const ids = body.items.map((i) => i.id);
    expect(ids).toContain(ok);
    expect(ids).toContain(empty);
    expect(ids).not.toContain(hidden);
    expect(ids).not.toContain(draft);
    const row = body.items.find((i) => i.id === ok);
    expect(row).toMatchObject({
      capacitySlots: 6,
      price: { amountMinor: 700, currency: 'AZN' },
      available: true,
      availableUnits: 3,
    });
    expect(body.items.find((i) => i.id === empty)).toMatchObject({
      available: false,
      availableUnits: 0,
    });
  });

  it('answers in the requested locale and rejects nothing unknown', async () => {
    const res = await routes.packaging(hostReq(`${ORIGIN}${PKG}?locale=en&x=1`));
    expect(res.status).toBe(200);
    const bad = await routes.packaging(hostReq(`${ORIGIN}${PKG}?locale=fr`));
    expect(bad.status).toBe(422);
  });
});

describe('POST /box-builder/validate: price and success', () => {
  it('prices packaging + items on the server and ignores client prices by refusing them', async () => {
    const pkg = await makePackaging({ capacity: 5, price: 500 });
    const a = await makeItem({ price: 1250 });
    const b = await makeItem({ price: 300 });
    const r = await check({
      packagingId: pkg,
      items: [
        { variantId: a.variantId, quantity: 2 },
        { variantId: b.variantId, quantity: 3 },
      ],
      giftMessage: 'Ad günün mübarək',
    });
    expect(r).toEqual({
      valid: true,
      priceMinor: { packaging: 500, items: 2 * 1250 + 3 * 300, total: 500 + 2500 + 900 },
      errors: [],
    });
    const forged = await call({
      packagingId: pkg,
      items: [{ variantId: a.variantId, quantity: 1, priceMinor: 1 }],
    });
    expect(forged.status).toBe(422);
  });

  it('capacity boundary: exactly full is valid, one more is over-capacity', async () => {
    const pkg = await makePackaging({ capacity: 3 });
    const a = await makeItem();
    const exact = await check({
      packagingId: pkg,
      items: [{ variantId: a.variantId, quantity: 3 }],
    });
    expect(exact.valid).toBe(true);
    const over = await check({
      packagingId: pkg,
      items: [{ variantId: a.variantId, quantity: 4 }],
    });
    expect(over.valid).toBe(false);
    expect(over.errors).toContainEqual({
      path: '/items',
      code: 'over-capacity',
      capacity: 3,
      used: 4,
    });
  });

  it('stock boundary: exact stock is valid, one more is insufficient-stock', async () => {
    const pkg = await makePackaging({ capacity: 10 });
    const a = await makeItem({ stock: 2 });
    expect(
      (await check({ packagingId: pkg, items: [{ variantId: a.variantId, quantity: 2 }] })).valid,
    ).toBe(true);
    const r = await check({ packagingId: pkg, items: [{ variantId: a.variantId, quantity: 3 }] });
    expect(r.errors).toEqual([
      { path: '/items/0/quantity', code: 'insufficient-stock', available: 2 },
    ]);
  });

  it('message boundary: 200 code points valid, 201 too long', async () => {
    const pkg = await makePackaging();
    const a = await makeItem();
    const items = [{ variantId: a.variantId, quantity: 1 }];
    expect((await check({ packagingId: pkg, items, giftMessage: 'ə'.repeat(200) })).valid).toBe(
      true,
    );
    const r = await check({ packagingId: pkg, items, giftMessage: 'ə'.repeat(201) });
    expect(r.errors).toEqual([{ path: '/giftMessage', code: 'message-too-long', limit: 200 }]);
    const ctl = await check({ packagingId: pkg, items, giftMessage: 'a\u0000b' });
    expect(codes(ctl)).toEqual(['/giftMessage:message-invalid-characters']);
  });
});

describe('POST /box-builder/validate: structured errors', () => {
  it('reports every item problem at its own path', async () => {
    const pkg = await makePackaging({ capacity: 20 });
    const draft = await makeItem({ publish: false });
    const noBox = await makeItem({ boxEligible: false });
    const noStock = await makeItem({ stock: 0 });
    const good = await makeItem();
    const unknown = crypto.randomUUID();
    const r = await check({
      packagingId: pkg,
      items: [
        { variantId: unknown, quantity: 1 },
        { variantId: draft.variantId, quantity: 1 },
        { variantId: noBox.variantId, quantity: 1 },
        { variantId: noStock.variantId, quantity: 1 },
        { variantId: good.variantId, quantity: 0 },
        { variantId: good.variantId, quantity: 1 },
      ],
    });
    expect(r.valid).toBe(false);
    expect(codes(r)).toEqual([
      '/items/0/variantId:unknown-variant',
      '/items/1/variantId:unpublished',
      '/items/2/variantId:not-box-eligible',
      '/items/3/quantity:out-of-stock',
      '/items/4/quantity:quantity-out-of-range',
      '/items/5/variantId:duplicate-variant',
    ]);
  });

  it('archived products and unpublished-after-the-fact variants are unpublished', async () => {
    const pkg = await makePackaging();
    const a = await makeItem();
    await setProductStatus(e, a.productId, 'archived');
    const r = await check({ packagingId: pkg, items: [{ variantId: a.variantId, quantity: 1 }] });
    expect(codes(r)).toEqual(['/items/0/variantId:unpublished']);
  });

  it('age-restricted items are refused while sales are disabled, allowed once enabled', async () => {
    const pkg = await makePackaging();
    const cat = await seedCategory(e);
    const p = await seedProduct(e, {
      categoryId: cat.id,
      stock: 5,
      boxEligible: true,
      soldSeparately: false,
    });
    const variantId = p.variants[0]?.id ?? '';
    await restrictCategory(e, cat.id);
    const body = { packagingId: pkg, items: [{ variantId, quantity: 1 }] };
    expect(codes(await check(body))).toEqual(['/items/0/variantId:age-restricted']);
    await enableCategorySales(e, cat.id);
    expect(codes(await check(body))).toEqual(['/items/0/variantId:age-restricted']);
    try {
      await setGlobalSwitch(e, true);
      expect((await check(body)).valid).toBe(true);
    } finally {
      await setGlobalSwitch(e, false);
    }
  });

  it('packaging problems: unknown, inactive, hidden, out of stock', async () => {
    const a = await makeItem();
    const items = [{ variantId: a.variantId, quantity: 1 }];
    const probe = async (packagingId: string) => codes(await check({ packagingId, items }));
    expect(await probe(crypto.randomUUID())).toEqual(['/packagingId:packaging-unknown']);
    expect(await probe(await makePackaging({ status: 'draft', visible: false }))).toEqual([
      '/packagingId:packaging-inactive',
    ]);
    const hidden = await makePackaging();
    await e.c.env.handle.db
      .update(packagingOptions)
      .set({ builderVisible: false })
      .where(eq(packagingOptions.id, hidden));
    expect(await probe(hidden)).toEqual(['/packagingId:packaging-inactive']);
    expect(await probe(await makePackaging({ stock: 0 }))).toEqual([
      '/packagingId:packaging-out-of-stock',
    ]);
  });

  it('an empty box is not valid', async () => {
    const pkg = await makePackaging({ price: 900 });
    const r = await check({ packagingId: pkg, items: [] });
    expect(r.valid).toBe(false);
    expect(codes(r)).toEqual(['/items:no-items']);
    expect(r.priceMinor).toEqual({ packaging: 900, items: 0, total: 900 });
  });
});

describe('POST /box-builder/validate: malformed input and guards', () => {
  const pkgId = crypto.randomUUID();
  const variantId = crypto.randomUUID();

  it.each([
    ['missing packagingId', { items: [] }],
    ['bad uuid', { packagingId: 'x', items: [] }],
    ['items missing', { packagingId: pkgId }],
    ['non-integer quantity', { packagingId: pkgId, items: [{ variantId, quantity: 1.5 }] }],
    ['string quantity', { packagingId: pkgId, items: [{ variantId, quantity: '1' }] }],
    ['huge quantity', { packagingId: pkgId, items: [{ variantId, quantity: 2 ** 40 }] }],
    ['extra field', { packagingId: pkgId, items: [], extra: 1 }],
    ['message not a string', { packagingId: pkgId, items: [], giftMessage: 5 }],
    ['message absurdly long', { packagingId: pkgId, items: [], giftMessage: 'a'.repeat(1001) }],
    [
      'more than 100 items',
      {
        packagingId: pkgId,
        items: Array.from({ length: 101 }, () => ({ variantId: crypto.randomUUID(), quantity: 1 })),
      },
    ],
  ])('422 for %s', async (_name, body) => {
    const res = await call(body);
    expect(res.status).toBe(422);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
  });

  it('100 items is accepted as input (business rules judge it)', async () => {
    const pkg = await makePackaging({ capacity: 100 });
    const r = await check({
      packagingId: pkg,
      items: Array.from({ length: 100 }, () => ({ variantId: crypto.randomUUID(), quantity: 1 })),
    });
    expect(r.errors.filter((x) => x.code === 'unknown-variant')).toHaveLength(100);
  });

  it('400 for broken JSON, 413 for an oversized body, 403 for a non-JSON content type', async () => {
    expect((await call('{not json')).status).toBe(400);
    const huge = await call(
      JSON.stringify({ packagingId: pkgId, items: [], pad: 'x'.repeat(70_000) }),
    );
    expect(huge.status).toBe(413);
    const wrong = await call('packagingId=1', { 'content-type': 'text/plain' });
    expect(wrong.status).toBe(403);
  });

  it('refuses a cross-site origin (CSRF parity with other public POST routes)', async () => {
    const res = await call(
      { packagingId: pkgId, items: [] },
      { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    );
    expect(res.status).toBe(403);
  });

  it('rate-limits per client: the limit passes, the next request is 429 with Retry-After', async () => {
    const limited = createBoxBuilderRoutes({
      deps: e.c.env.deps,
      limiter: createMemoryLimiter(2, 60_000),
    });
    const send = () => limited.validate(post(VALIDATE, { packagingId: pkgId, items: [] }));
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    const third = await send();
    expect(third.status).toBe(429);
    expect(Number(third.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
  });
});

describe('rate limit and spoofed X-Forwarded-For', () => {
  it('spoofed left-hand X-Forwarded-For entries do not buy a fresh budget; another real client has its own', async () => {
    const pk = await makePackaging();
    const limited = createBoxBuilderRoutes({
      deps: e.c.env.deps,
      limiter: createMemoryLimiter(60, 60_000),
    });
    let last = 0;
    for (let i = 1; i <= 61; i++) {
      const res = await limited.validate(
        post(VALIDATE, { packagingId: pk, items: [] }, { 'x-forwarded-for': `10.9.${i}.${i}, 198.51.100.7, 127.0.0.1` }),
      );
      last = res.status;
      if (i <= 60) expect(res.status).toBe(200);
    }
    expect(last).toBe(429);
    const other = await limited.validate(
      post(VALIDATE, { packagingId: pk, items: [] }, { 'x-forwarded-for': '198.51.100.8' }),
    );
    expect(other.status).toBe(200);
  });
});

describe('ADR-022 builder picker filters on the product listing', () => {
  it('boxEligible=true&inStock=true with brand/price filters and the category tree', async () => {
    const cat = await seedCategory(e);
    const inStock = await seedProduct(e, {
      categoryId: cat.id,
      boxEligible: true,
      soldSeparately: false,
      stock: 4,
      priceMinor: 800,
    });
    const oos = await seedProduct(e, {
      categoryId: cat.id,
      boxEligible: true,
      soldSeparately: false,
      stock: 0,
      priceMinor: 900,
    });
    const plain = await seedProduct(e, { categoryId: cat.id, stock: 4, priceMinor: 850 });
    const ids = (b: Awaited<ReturnType<typeof listOk>>) => b.items.map((i) => i.id);

    const picker = await listOk(e, `boxEligible=true&inStock=true&category=${cat.slug}`);
    expect(ids(picker)).toEqual([inStock.id]);
    const all = await listOk(e, `boxEligible=true&category=${cat.slug}`);
    expect(ids(all).sort()).toEqual([inStock.id, oos.id].sort());
    expect(ids(all)).not.toContain(plain.id);
    const priced = await listOk(
      e,
      `boxEligible=true&category=${cat.slug}&priceMin=850&priceMax=900`,
    );
    expect(ids(priced)).toEqual([oos.id]);

    const tree = await e.routes.categoriesList(
      hostReq(`${ORIGIN}/api/v1/categories?boxEligible=true`),
    );
    expect(tree.status).toBe(200);
    expect(JSON.stringify(await tree.json())).toContain(cat.slug);
    expect((await getList(e, 'boxEligible=true&kind=gift_box')).status).toBe(422);
  });

  it('a box-eligible flag change is reflected by validate (patch to not eligible)', async () => {
    const pkg = await makePackaging();
    const a = await makeItem();
    const items = [{ variantId: a.variantId, quantity: 1 }];
    expect((await check({ packagingId: pkg, items })).valid).toBe(true);
    const { productId } = a;
    const [row] = await e.c.env.handle.db.select().from(products).where(eq(products.id, productId));
    expect(row).toBeDefined();
    const res = await patchProduct(
      e.c,
      e.c.writer,
      { id: productId, version: row?.version ?? 1 },
      { boxEligible: false, soldSeparately: true },
    );
    expect(res.status).toBe(200);
    expect(codes(await check({ packagingId: pkg, items }))).toEqual([
      '/items/0/variantId:not-box-eligible',
    ]);
  });
});
