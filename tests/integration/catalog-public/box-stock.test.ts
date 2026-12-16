import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPublicBoxRoutes } from '@/lib/storefront-boxes';
import { createPublicDiscoveryRoutes } from '@/server/discovery';
import { hostReq, ORIGIN } from '../../helpers/http';
import { adminRequest, CURSOR_KEY, withId } from '../../helpers/staff';
import { adjustStock, lifecycle, makePublishable, seedMedia } from '../catalog-products/helpers';
import { createPublicEnv, getDetail, listOk, seedCategory, uniq, type PublicEnv } from './helpers';

let e: PublicEnv;
beforeAll(async () => {
  e = await createPublicEnv();
});
afterAll(async () => {
  await e.close();
});

async function makeBox(componentStock: number, packagingStock: number, quantity = 2) {
  const c = e.c;
  const component = await makePublishable(c);
  const variant = component.variants[0];
  if (!variant?.inventory) throw new Error('no stock row');
  if (componentStock > 0) await adjustStock(c, variant.inventory.itemId, componentStock);
  expect((await lifecycle(c, c.publisher, component, 'publish')).status).toBe(200);

  const pkgRes = await c.env.packaging.packagingCreate(
    adminRequest('/api/v1/admin/packaging', {
      cookie: c.writer.cookie,
      body: {
        sku: uniq('PKG-'),
        capacitySlots: 6,
        priceMinor: 500,
        status: 'active',
        translations: { az: { name: 'Qutu' } },
      },
    }),
  );
  const pkg = (await pkgRes.json()) as { id: string; stock: { itemId: string } };
  if (packagingStock > 0) await adjustStock(c, pkg.stock.itemId, packagingStock);

  const cat = await seedCategory(e);
  const res = await c.env.giftBoxes.giftBoxCreate(
    adminRequest('/api/v1/admin/gift-boxes', {
      cookie: c.writer.cookie,
      body: {
        sku: uniq('BOX-'),
        priceMinor: 4500,
        packagingOptionId: pkg.id,
        translations: { az: { name: uniq('Hediyye ') } },
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: [await seedMedia(c)],
        components: [{ variantId: variant.id, quantity }],
      },
    }),
  );
  if (res.status !== 201) throw new Error(`box create ${res.status}`);
  const box = (await res.json()) as {
    id: string;
    version: number;
    translations: { az: { slug: string } };
  };
  const pub = await c.env.giftBoxes.giftBoxPublish(
    adminRequest(`/api/v1/admin/gift-boxes/${box.id}/publish`, {
      cookie: c.publisher.cookie,
      body: {},
      headers: { 'if-match': `"${box.version}"` },
    }),
    withId(box.id) as never,
  );
  expect(pub.status).toBe(200);
  return { id: box.id, slug: box.translations.az.slug };
}

describe('gift box stock agrees across discovery, listing, product detail and box detail', () => {
  it.each([
    ['in stock', 7, 10, 3],
    ['component short', 1, 10, 0],
    ['no packaging', 7, 0, 0],
  ])('%s', async (_name, componentStock, packagingStock, units) => {
    const box = await makeBox(componentStock, packagingStock);
    const inStock = units > 0;

    const boxRoutes = createPublicBoxRoutes({ deps: e.c.env.deps, cursorKey: CURSOR_KEY });
    const boxBody = (await (
      await boxRoutes.boxGet(hostReq(`${ORIGIN}/api/v1/gift-boxes/${box.slug}`), {
        params: Promise.resolve({ slug: box.slug }),
      } as never)
    ).json()) as { available: boolean; availableUnits: number };
    expect(boxBody).toMatchObject({ available: inStock, availableUnits: units });

    const listed = await listOk(e, 'kind=gift_box');
    expect(listed.items.find((i) => i.id === box.id)?.inStock).toBe(inStock);
    const filtered = await listOk(e, 'kind=gift_box&inStock=true');
    expect(filtered.items.some((i) => i.id === box.id)).toBe(inStock);

    const discovery = createPublicDiscoveryRoutes({ deps: e.c.env.deps, cursorKey: CURSOR_KEY });
    const res = await discovery.results(hostReq(`${ORIGIN}/api/v1/discovery/results`));
    expect(res.status).toBe(200);
    const found = (await res.json()) as { items: { id: string; inStock: boolean }[] };
    expect(found.items.find((i) => i.id === box.id)?.inStock).toBe(inStock);

    const detail = (await (await getDetail(e, box.slug)).json()) as {
      inStock: boolean;
      variants: { inStock: boolean; available: number }[];
    };
    expect(detail.inStock).toBe(inStock);
    expect(detail.variants[0]).toMatchObject({ inStock, available: units });
  });
});
