import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { packagingOptions, productTranslations, productVariants, products } from '@/db/schema';
import { createPublicBoxRoutes } from '@/lib/storefront-boxes';
import { hostReq, ORIGIN } from '../../helpers/http';
import { adminRequest, CURSOR_KEY, withId } from '../../helpers/staff';
import {
  adjustStock,
  createCatalogEnv,
  lifecycle,
  makeCategory,
  makePublishable,
  seedMedia,
  uniq,
  type CatalogEnv,
} from '../catalog-products/helpers';

let c: CatalogEnv;
let routes: ReturnType<typeof createPublicBoxRoutes>;
beforeAll(async () => {
  c = await createCatalogEnv();
  routes = createPublicBoxRoutes({ deps: c.env.deps, cursorKey: CURSOR_KEY });
});
afterAll(async () => {
  await c.env.close();
});

const db = () => c.env.handle.db;
let n = 0;
const sku = () => `PB-${++n}-${Math.random().toString(36).slice(2, 6)}`;

const list = (q = '') =>
  routes.boxesList(hostReq(`${ORIGIN}/api/v1/gift-boxes${q ? `?${q}` : ''}`));
const detail = (slug: string, q = '') =>
  routes.boxGet(
    hostReq(`${ORIGIN}/api/v1/gift-boxes/${slug}${q ? `?${q}` : ''}`, { redirect: 'manual' }),
    {
      params: Promise.resolve({ slug }),
    } as never,
  );

interface Item {
  id: string;
  slug: string;
  name: string;
  available: boolean;
  availableUnits: number;
  unavailableReason: string | null;
  itemCount: number;
  contentLocale: string;
}
interface Detail extends Item {
  components: { name: string; quantity: number; productSlug: string }[];
  packaging: { name: string } | null;
}

async function makePackaging(stock: number, status = 'active') {
  const res = await c.env.packaging.packagingCreate(
    adminRequest('/api/v1/admin/packaging', {
      cookie: c.writer.cookie,
      body: {
        sku: sku(),
        capacitySlots: 6,
        priceMinor: 500,
        status,
        translations: { az: { name: 'Qutu AZ' }, en: { name: 'Box EN' } },
      },
    }),
  );
  if (res.status !== 201) throw new Error(`packaging ${res.status}`);
  const p = (await res.json()) as { id: string; stock: { itemId: string } };
  if (stock > 0) await adjustStock(c, p.stock.itemId, stock);
  return p.id;
}

async function makeComponent(stock: number) {
  const p = await makePublishable(c);
  const variant = p.variants[0];
  if (!variant?.inventory) throw new Error('no stock row');
  if (stock > 0) await adjustStock(c, variant.inventory.itemId, stock);
  const res = await lifecycle(c, c.publisher, p, 'publish');
  if (res.status !== 200) throw new Error(`component publish ${res.status}`);
  return { productId: p.id, variantId: variant.id };
}

async function makeBox(o: {
  packagingId: string;
  variantId: string;
  quantity?: number;
  publish?: boolean;
  enName?: string;
}): Promise<{ id: string; version: number; slug: string; enSlug: string }> {
  const cat = await makeCategory(c, {}, c.writer);
  const res = await c.env.giftBoxes.giftBoxCreate(
    adminRequest('/api/v1/admin/gift-boxes', {
      cookie: c.writer.cookie,
      body: {
        sku: sku(),
        priceMinor: 4500,
        packagingOptionId: o.packagingId,
        translations: {
          az: { name: uniq('Qutu ') },
          ...(o.enName ? { en: { name: o.enName } } : {}),
        },
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: [await seedMedia(c)],
        components: [{ variantId: o.variantId, quantity: o.quantity ?? 1 }],
      },
    }),
  );
  if (res.status !== 201) throw new Error(`box create ${res.status}`);
  const box = (await res.json()) as {
    id: string;
    version: number;
    translations: { az: { slug: string }; en?: { slug: string } };
  };
  if (o.publish !== false) {
    const pub = await c.env.giftBoxes.giftBoxPublish(
      adminRequest(`/api/v1/admin/gift-boxes/${box.id}/publish`, {
        cookie: c.publisher.cookie,
        body: {},
        headers: { 'if-match': `"${box.version}"` },
      }),
      withId(box.id) as never,
    );
    if (pub.status !== 200) throw new Error(`box publish ${pub.status} ${await pub.text()}`);
  }
  return {
    id: box.id,
    version: box.version,
    slug: box.translations.az.slug,
    enSlug: box.translations.en?.slug ?? '',
  };
}

const get = async (slug: string, q = '') => (await (await detail(slug, q)).json()) as Detail;

describe('availability and contents', () => {
  it('available box: units = min(packaging, floor(component / qty)); contents public', async () => {
    const comp = await makeComponent(7);
    const pkg = await makePackaging(10);
    const box = await makeBox({ packagingId: pkg, variantId: comp.variantId, quantity: 2 });
    const res = await detail(box.slug);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Detail;
    expect(body).toMatchObject({
      available: true,
      availableUnits: 3,
      unavailableReason: null,
      itemCount: 2,
      packaging: { name: 'Qutu AZ' },
    });
    expect(body.components).toHaveLength(1);
    expect(body.components[0]).toMatchObject({ quantity: 2 });
    const text = JSON.stringify(body);
    for (const k of ['"sku"', 'packagingOptionId', 'version', 'createdBy', 'status']) {
      expect(text).not.toContain(k);
    }
  });

  it('unavailable: no stock, archived packaging, draft or archived component', async () => {
    const comp = await makeComponent(5);
    const pkgEmpty = await makePackaging(0);
    const noStock = await makeBox({ packagingId: pkgEmpty, variantId: comp.variantId });
    expect(await get(noStock.slug)).toMatchObject({
      available: false,
      availableUnits: 0,
      unavailableReason: 'stock',
    });

    const pkg = await makePackaging(5);
    const archivedPkg = await makeBox({ packagingId: pkg, variantId: comp.variantId });
    await db()
      .update(packagingOptions)
      .set({ status: 'archived' })
      .where(eq(packagingOptions.id, pkg));
    expect(await get(archivedPkg.slug)).toMatchObject({
      available: false,
      unavailableReason: 'packaging',
      packaging: null,
    });

    const secret = await makeComponent(5);
    const pkg2 = await makePackaging(5);
    const withDraft = await makeBox({ packagingId: pkg2, variantId: secret.variantId });
    const [tr] = await db()
      .select({ name: productTranslations.name })
      .from(productTranslations)
      .where(eq(productTranslations.productId, secret.productId));
    await db()
      .update(products)
      .set({ status: 'draft', publishedAt: null })
      .where(eq(products.id, secret.productId));
    const d = await get(withDraft.slug);
    expect(d).toMatchObject({ available: false, unavailableReason: 'component', components: [] });
    expect(JSON.stringify(d)).not.toContain(tr?.name ?? 'x-none');

    const secret2 = await makeComponent(5);
    const withArchived = await makeBox({ packagingId: pkg2, variantId: secret2.variantId });
    await db()
      .update(products)
      .set({ status: 'archived', publishedAt: null })
      .where(eq(products.id, secret2.productId));
    expect(await get(withArchived.slug)).toMatchObject({
      available: false,
      unavailableReason: 'component',
      components: [],
    });

    const inactive = await makeComponent(5);
    const withInactive = await makeBox({ packagingId: pkg2, variantId: inactive.variantId });
    await db()
      .update(productVariants)
      .set({ status: 'inactive' })
      .where(eq(productVariants.id, inactive.variantId));
    expect((await get(withInactive.slug)).unavailableReason).toBe('component');
  });
});

describe('visibility', () => {
  it('draft and archived boxes: 404 detail, absent from list; standard slug is 404', async () => {
    const comp = await makeComponent(5);
    const pkg = await makePackaging(5);
    const draft = await makeBox({ packagingId: pkg, variantId: comp.variantId, publish: false });
    expect((await detail(draft.slug)).status).toBe(404);
    const pub = await makeBox({ packagingId: pkg, variantId: comp.variantId });
    await db()
      .update(products)
      .set({ status: 'archived', publishedAt: null })
      .where(eq(products.id, pub.id));
    expect((await detail(pub.slug)).status).toBe(404);
    const [std] = await db()
      .select({ slug: productTranslations.slug })
      .from(productTranslations)
      .where(eq(productTranslations.productId, comp.productId));
    expect((await detail(std?.slug ?? 'x')).status).toBe(404);
    const ids = ((await (await list('limit=100')).json()) as { items: Item[] }).items.map(
      (i) => i.id,
    );
    expect(ids).not.toContain(draft.id);
    expect(ids).not.toContain(pub.id);
  });
});

describe('locale fallback', () => {
  it('uses en when present, az otherwise', async () => {
    const comp = await makeComponent(5);
    const pkg = await makePackaging(5);
    const box = await makeBox({ packagingId: pkg, variantId: comp.variantId, enName: 'Gift EN' });
    const redirect = await detail(box.slug, 'locale=en');
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get('location')).toBe(`/api/v1/gift-boxes/${box.enSlug}?locale=en`);
    expect(await get(box.enSlug, 'locale=en')).toMatchObject({ contentLocale: 'en' });
    const plain = await makeBox({ packagingId: pkg, variantId: comp.variantId });
    const fb = await get(plain.slug, 'locale=en');
    expect(fb).toMatchObject({ contentLocale: 'az', packaging: { name: 'Box EN' } });
  });
});

describe('pagination and validation', () => {
  it('lists every published box across pages (> 24)', async () => {
    const comp = await makeComponent(50);
    const pkg = await makePackaging(50);
    const made: string[] = [];
    for (let i = 0; i < 26; i++) {
      made.push((await makeBox({ packagingId: pkg, variantId: comp.variantId })).id);
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await list(cursor ? `cursor=${cursor}` : '');
      expect(res.status).toBe(200);
      const body = (await res.json()) as { items: Item[]; nextCursor: string | null };
      expect(body.items.length).toBeLessThanOrEqual(24);
      seen.push(...body.items.map((i) => i.id));
      cursor = body.nextCursor;
      pages++;
    } while (cursor);
    expect(pages).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(seen.length);
    for (const id of made) expect(seen).toContain(id);
  }, 120_000);

  it('rejects invalid input with 422', async () => {
    for (const q of ['sort=relevance', 'limit=0', 'limit=abc', 'cursor=bad', 'locale=de']) {
      expect((await list(q)).status, q).toBe(422);
    }
    expect((await list('cursor=aaa.bbb')).status).toBe(422);
    expect((await detail('Bad_Slug')).status).toBe(404);
    expect((await detail('x', 'locale=de')).status).toBe(422);
  });
});

describe('MG-153 QA probes', () => {
  it('restricted-age component or box is hidden like products (sales disabled)', async () => {
    const comp = await makeComponent(5);
    const pkg = await makePackaging(5);
    const box = await makeBox({ packagingId: pkg, variantId: comp.variantId });
    await db().execute(
      sql`UPDATE categories SET age_restricted = true WHERE id IN (SELECT category_id FROM product_categories WHERE product_id = ${comp.productId})`,
    );
    const d = await get(box.slug);
    expect(d).toMatchObject({ available: false, unavailableReason: 'component', components: [] });
    await db().execute(
      sql`UPDATE categories SET age_restricted = true WHERE id IN (SELECT category_id FROM product_categories WHERE product_id = ${box.id})`,
    );
    expect((await detail(box.slug)).status).toBe(404);
    const ids = ((await (await list('limit=100')).json()) as { items: Item[] }).items.map(
      (i) => i.id,
    );
    expect(ids).not.toContain(box.id);
  });

  it('price sort is stable across pages with equal prices; raw list JSON has no admin keys', async () => {
    const comp = await makeComponent(50);
    const pkg = await makePackaging(50);
    for (let i = 0; i < 5; i++) await makeBox({ packagingId: pkg, variantId: comp.variantId });
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await list(`sort=price&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      const raw = await res.text();
      for (const k of ['"sku"', 'packagingOptionId', '"version"', 'createdBy', '"status"']) {
        expect(raw).not.toContain(k);
      }
      const body = JSON.parse(raw) as { items: Item[]; nextCursor: string | null };
      seen.push(...body.items.map((i) => i.id));
      cursor = body.nextCursor;
    } while (cursor);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBeGreaterThanOrEqual(5);
  }, 120_000);
});
