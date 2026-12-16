import { randomUUID } from 'node:crypto';
import { request as pwRequest, test as setup, type APIRequestContext } from '@playwright/test';
import { ADMIN, OWNER_STATE } from '../helpers';
import { solidPng } from '../helpers/png';

// Same catalog as storefront-shop.spec.ts plus a box with a long Azerbaijani name.
interface Entity {
  id: string;
  version: number;
  variants: { id: string; inventory: { itemId: string } | null }[];
  stock: { itemId: string };
}

const owner = () =>
  pwRequest.newContext({ storageState: OWNER_STATE, extraHTTPHeaders: { origin: ADMIN } });

async function api(
  ctx: APIRequestContext,
  path: string,
  body: unknown,
  version?: number,
): Promise<Entity> {
  const res = await ctx.post(`${ADMIN}/api/v1/admin${path}`, {
    data: body,
    headers: {
      'idempotency-key': randomUUID(),
      ...(version === undefined ? {} : { 'if-match': `"${version}"` }),
    },
  });
  if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
  return (await res.json()) as Entity;
}



setup('phone catalog', async () => {
  const ctx = await owner();
  try {
    const cat = await api(ctx, '/categories', {
      status: 'published',
      translations: {
        az: { name: 'E2E Alış', slug: 'e2e-shop-kat' },
        en: { name: 'E2E Shop', slug: 'e2e-shop-cat' },
      },
    });
    const up = await ctx.post(`${ADMIN}/api/v1/admin/media`, {
      multipart: {
        file: {
          name: 'shop.png',
          mimeType: 'image/png',
          buffer: solidPng(600, 750, [100, 80, 60]),
        },
        altAz: 'E2E alış',
      },
    });
    const media = ((await up.json()) as { id: string }).id;

    const product = async (slug: string, name: string, stock: number) => {
      let p = await api(ctx, '/products', {
        translations: {
          az: { name, slug },
          en: { name: `${name} EN`, slug: `${slug}-en` },
        },
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: [media],
        boxEligible: true,
      });
      p = await api(
        ctx,
        `/products/${p.id}/variants`,
        { sku: slug.toUpperCase(), priceMinor: 2500 },
        p.version,
      );
      const variant = p.variants[p.variants.length - 1];
      const item = variant?.inventory?.itemId ?? '';
      await api(ctx, `/inventory/${item}/adjustments`, { delta: stock, reason: 'E2E' });
      await api(ctx, `/products/${p.id}/publish`, {}, p.version);
      return { variantId: variant?.id ?? '', item };
    };
    const main = await product(
      'e2e-shop-kise',
      'E2E Alış Kisəsi Çox Uzun Adlı Əl İşi Dəri Məhsul',
      40,
    );
    await product('e2e-shop-son', 'E2E Son Qayış', 1);

    await product('e2e-shop-tek', 'E2E Tək Kəmər', 1);
    const pack = await api(ctx, '/packaging', {
      sku: 'SHOP-PKG',
      capacitySlots: 3,
      priceMinor: 500,
      status: 'active',
      builderVisible: true,
      primaryMediaId: media,
      mediaIds: [media],
      translations: { az: { name: 'E2E Alış qutusu' }, en: { name: 'E2E Shop box' } },
    });
    await api(ctx, `/inventory/${pack.stock.itemId}/adjustments`, { delta: 50, reason: 'E2E' });

    const box = await api(ctx, '/gift-boxes', {
      sku: 'SHOP-BOX',
      priceMinor: 6000,
      packagingOptionId: pack.id,
      components: [{ variantId: main.variantId, quantity: 2 }],
      translations: {
        az: { name: 'E2E Alış Dəsti', slug: 'e2e-shop-dest' },
        en: { name: 'E2E Shop Set', slug: 'e2e-shop-set' },
      },
      categoryIds: [cat.id],
      primaryCategoryId: cat.id,
      media: [media],
    });
    await api(ctx, `/gift-boxes/${box.id}/publish`, {}, box.version);
    const long = await api(ctx, '/gift-boxes', {
      sku: 'SHOP-BOX-LONG',
      priceMinor: 12900,
      packagingOptionId: pack.id,
      components: [{ variantId: main.variantId, quantity: 1 }],
      translations: {
        az: { name: 'Səyahətsevər kişi üçün dəri aksesuarlar dəsti', slug: 'e2e-uzun-dest' },
        en: { name: 'Leather travel accessories set for him', slug: 'e2e-long-set' },
      },
      categoryIds: [cat.id],
      primaryCategoryId: cat.id,
      media: [media],
    });
    await api(ctx, `/gift-boxes/${long.id}/publish`, {}, long.version);

    const other = await api(ctx, '/categories', {
      status: 'published',
      translations: { az: { name: 'E2E Ev', slug: 'e2e-ev' } },
    });
    let flow = await api(ctx, '/discovery-flows', { name: 'E2E phone' });
    for (const body of [
      {
        type: 'category_set',
        selection: 'multi',
        translations: { az: { title: 'Nəyə maraq göstərir?' } },
        options: [
          { categoryId: cat.id, translations: { az: { label: 'Səyahət və gəzinti' } } },
          { categoryId: other.id, translations: { az: { label: 'Ev və rahatlıq' } } },
        ],
      },
      {
        type: 'price_band',
        selection: 'single',
        translations: { az: { title: 'Büdcəniz nə qədərdir?' } },
        options: [
          { maxMinor: 50000, translations: { az: { label: '500 ₼-dək' } } },
          { minMinor: 50000, translations: { az: { label: '500 ₼ və yuxarı' } } },
        ],
      },
    ]) {
      await api(ctx, `/discovery-flows/${flow.id}/steps`, body, flow.version);
      const res = await ctx.get(`${ADMIN}/api/v1/admin/discovery-flows/${flow.id}`);
      flow = (await res.json()) as Entity;
    }
    await api(ctx, `/discovery-flows/${flow.id}/activate`, {}, flow.version);

    // The seed already has the "Bakı" zone; its rates are what the buyer is offered.
    const listed = await ctx.get(`${ADMIN}/api/v1/admin/delivery/zones`);
    const zones = (await listed.json()) as {
      items: { id: string; areas: { city: string }[] }[];
    };
    const zone = zones.items.find((z) => z.areas.some((a) => a.city === 'Bakı'));
    if (!zone) throw new Error('Bakı zone missing');
    for (const [code, type, az, en, priceMinor] of [
      ['e2e-courier', 'courier', 'E2E Kuryer', 'E2E Courier', 500],
      ['e2e-pickup', 'pickup', 'E2E Götürmə', 'E2E Pickup', 0],
    ] as const) {
      const method = await api(ctx, '/delivery/methods', {
        code,
        type,
        translations: { az: { name: az, leadTime: '1-2 gün' }, en: { name: en } },
      });
      await api(ctx, '/delivery/rates', { methodId: method.id, zoneId: zone.id, priceMinor });
      if (type === 'pickup') {
        await api(ctx, '/delivery/pickup-points', {
          methodId: method.id,
          translations: {
            az: { name: 'E2E Mərkəz', address: 'Nizami küçəsi 1', hours: '10:00-19:00' },
          },
        });
      }
    }
  } finally {
    await ctx.dispose();
  }
});
