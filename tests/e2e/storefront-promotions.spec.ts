import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  expect,
  request as pwRequest,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../scripts/e2e/env';
import { solidPng } from './helpers/png';
import { ADMIN, OWNER_STATE, expectNoAxeViolations, ownClientIp } from './helpers';

// MG-213: promotion display on listing, product page and cart against the real API. Promotions are
// seeded through the admin API. Set PROMO_SHOTS_DIR to save a screenshot per state and width (LES-025).
const SHOTS = process.env['PROMO_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1440];
const CAT = 'e2e-promo-kat';
const CODE = 'PROMO10';
const BIG = 'BIGSPEND';
const SHIP = 'FREESHIP';

async function api<T>(
  ctx: APIRequestContext,
  method: 'POST' | 'PUT' | 'PATCH',
  path: string,
  body: unknown,
  ifMatch?: number,
): Promise<T> {
  const res = await ctx.fetch(`${ADMIN}/api/v1/admin${path}`, {
    method,
    data: body,
    headers: {
      'idempotency-key': randomUUID(),
      ...(ifMatch === undefined ? {} : { 'if-match': `"${ifMatch}"` }),
    },
  });
  if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
}

interface Product {
  id: string;
  version: number;
  variants: { inventory: { itemId: string } | null }[];
}
interface Promotion {
  id: string;
  version: number;
}

async function seed(): Promise<void> {
  const ctx = await pwRequest.newContext({
    storageState: OWNER_STATE,
    extraHTTPHeaders: { origin: ADMIN },
  });
  try {
    const cat = await api<{ id: string }>(ctx, 'POST', '/categories', {
      status: 'published',
      translations: {
        az: { name: 'E2E Promo Kateqoriya', slug: CAT },
        en: { name: 'E2E Promo Category', slug: 'e2e-promo-cat' },
      },
    });
    const up = await ctx.post(`${ADMIN}/api/v1/admin/media`, {
      multipart: {
        file: { name: 'p.png', mimeType: 'image/png', buffer: solidPng(600, 750, [120, 90, 70]) },
        altAz: 'E2E promo',
      },
    });
    if (!up.ok()) throw new Error(`media: ${up.status()} ${await up.text()}`);
    const mediaId = ((await up.json()) as { id: string }).id;
    const ids: Record<string, string> = {};
    for (const [slug, name, price] of [
      ['e2e-promo-auto', 'E2E Endirimli Kisə', 10000],
      ['e2e-promo-kupon', 'E2E Kupon Kisəsi', 6000],
    ] as const) {
      let p = await api<Product>(ctx, 'POST', '/products', {
        translations: { az: { name, slug }, en: { name: `${name} EN`, slug: `${slug}-en` } },
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: [mediaId],
      });
      p = await api<Product>(
        ctx,
        'POST',
        `/products/${p.id}/variants`,
        { sku: slug.toUpperCase(), priceMinor: price },
        p.version,
      );
      const item = p.variants[0]?.inventory?.itemId;
      if (item) {
        await api(ctx, 'POST', `/inventory/${item}/adjustments`, { delta: 20, reason: 'E2E' });
      }
      await api(ctx, 'POST', `/products/${p.id}/publish`, {}, p.version);
      ids[slug] = p.id;
    }
    const startsAt = new Date(Date.now() - 3_600_000).toISOString();
    const promo = async (
      body: Record<string, unknown>,
      productIds: string[],
      code?: string,
    ): Promise<void> => {
      let pr = await api<Promotion>(ctx, 'POST', '/promotions', { startsAt, ...body });
      if (productIds.length > 0) {
        pr = await api<Promotion>(ctx, 'PUT', `/promotions/${pr.id}/targets`, {
          version: pr.version,
          productIds,
          categoryIds: [],
        });
      }
      if (code) await api(ctx, 'POST', `/promotions/${pr.id}/coupons`, { code });
      await api(ctx, 'PATCH', `/promotions/${pr.id}`, { version: pr.version, status: 'active' });
    };
    await promo({ name: 'Yay endirimi', kind: 'product_percent', value: 2000, isAutomatic: true }, [
      ids['e2e-promo-auto']!,
    ]);
    await promo(
      { name: 'Kupon 10', kind: 'order_percent', value: 1000, minOrderMinor: 5000 },
      [],
      CODE,
    );
    await promo(
      { name: 'Böyük alış', kind: 'order_fixed', value: 500, minOrderMinor: 10_000_000 },
      [],
      BIG,
    );
    await promo({ name: 'Pulsuz çatdırılma', kind: 'free_delivery' }, [], SHIP);

    // A courier method with a non-zero fee so the waived delivery changes the total.
    const listed = await ctx.get(`${ADMIN}/api/v1/admin/delivery/zones`);
    const zones = (await listed.json()) as { items: { id: string; areas: { city: string }[] }[] };
    const zone = zones.items.find((z) => z.areas.some((a) => a.city === 'Bakı'));
    if (!zone) throw new Error('Bakı zone missing');
    const method = await api<{ id: string }>(ctx, 'POST', '/delivery/methods', {
      code: 'e2e-promo-kuryer',
      type: 'courier',
      translations: {
        az: { name: 'E2E Promo Kuryer', leadTime: '1 gün' },
        en: { name: 'E2E Promo Courier' },
      },
    });
    await api(ctx, 'POST', '/delivery/rates', {
      methodId: method.id,
      zoneId: zone.id,
      priceMinor: 700,
    });
  } finally {
    await ctx.dispose();
  }
}

async function audit(page: Page, name: string): Promise<void> {
  const before = page.viewportSize()!;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await page.evaluate(() => {
      const el = document.documentElement;
      return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
    });
    expect(overflow, `${name} ${width} overflow`).toBeLessThanOrEqual(0);
    const underlined = await page.evaluate(() =>
      [...document.querySelectorAll('main *')]
        .filter((el) => getComputedStyle(el).textDecorationLine.includes('underline'))
        .map((el) => el.tagName),
    );
    expect(underlined, `${name} ${width} underline`).toEqual([]);
    if (width === 320 || width === 768 || width === 1440) await expectNoAxeViolations(page);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: `${SHOTS}/promo-${name}-${width}.png`, fullPage: true });
    }
  }
  await page.setViewportSize(before);
}

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.use({ baseURL: E2E_APP_ORIGIN, viewport: { width: 1280, height: 900 } });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  await seed();
});
test.beforeEach(async ({ page }) => ownClientIp(page));

test('listing and product page show the promotion price', async ({ page }) => {
  await page.goto(`/kataloq/${CAT}`);
  const card = page.getByRole('listitem').filter({ hasText: 'E2E Endirimli Kisə' });
  await expect(card).toContainText(/Endirimli qiymət:\s*80/);
  await expect(card.locator('s')).toContainText('Əvvəlki qiymət');
  await expect(card.getByText('Yay endirimi')).toBeVisible();
  const plain = page.getByRole('listitem').filter({ hasText: 'E2E Kupon Kisəsi' });
  await expect(plain.locator('s')).toHaveCount(0);
  await audit(page, 'listing');

  await page.goto('/mehsul/e2e-promo-auto');
  await expect(page.getByRole('main')).toContainText(/Endirimli qiymət:\s*80/);
  await expect(page.locator('main s')).toContainText('100');
  await expect(page.getByText('Yay endirimi')).toBeVisible();
  await audit(page, 'pdp');
});

test('cart: coupon applies, shows savings, errors and removes', async ({ page }) => {
  await page.goto('/mehsul/e2e-promo-kupon', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Səbətə əlavə et' }).click();
  await expect(page.getByText(/Səbətə əlavə olundu/)).toBeVisible();
  await page.goto('/sebet');
  await expect(page.getByLabel('Promo kod')).toBeVisible();
  await audit(page, 'cart-plain');

  const input = page.getByLabel('Promo kod');
  await input.fill('YOXDUR');
  await page.getByRole('button', { name: 'Tətbiq et' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'keçərli deyil' })).toBeVisible();
  await expect(input).toBeFocused();
  await audit(page, 'cart-invalid');

  await input.fill(BIG);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'minimum' })).toBeVisible();

  await input.fill(CODE.toLowerCase());
  await page.getByRole('button', { name: 'Tətbiq et' }).click();
  const chip = page.locator('[class*="promoChip"]');
  await expect(chip).toContainText('Kupon 10');
  await expect(chip).toContainText(CODE);
  await expect(page.getByText('Qənaət')).toBeVisible();
  await expect(page.getByText('−6,00')).toBeVisible();
  await audit(page, 'cart-coupon');

  await chip.getByRole('button', { name: /Sil/ }).click();
  await expect(page.getByText('Qənaət')).toHaveCount(0);
  await expect(chip).toHaveCount(0);
  await expect(page.getByLabel('Promo kod')).toBeFocused();
});

test('checkout: free-delivery coupon quotes and places without a cart-changed error', async ({
  page,
}) => {
  await page.goto('/mehsul/e2e-promo-kupon', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Səbətə əlavə et' }).click();
  await expect(page.getByText(/Səbətə əlavə olundu/)).toBeVisible();
  await page.goto('/sebet');
  await page.getByLabel('Promo kod').fill(SHIP);
  await page.getByRole('button', { name: 'Tətbiq et' }).click();
  await expect(page.locator('[class*="promoChip"]')).toContainText(SHIP);

  await page.goto('/sifaris', { waitUntil: 'networkidle' });
  await page.getByLabel(/^Ad və soyad$/).fill('Əli Məmmədov');
  await page.getByLabel(/^E-poçt$/).fill('eli@example.invalid');
  await page.getByLabel(/^Telefon$/).fill('+994 50 123 45 67');
  await page.getByRole('button', { name: 'Davam et', exact: true }).click();
  await page.getByLabel('Şəhər').fill('Bakı');
  await page.getByRole('button', { name: 'Çatdırılma üsullarını göstər' }).click();
  await page.getByRole('radio', { name: /E2E Promo Kuryer/ }).check();
  await page.getByLabel('Küçə və ev ünvanı').fill('Nizami küçəsi 10');
  await page.getByRole('button', { name: 'Davam et', exact: true }).click();

  const summary = page.locator('dl[aria-live]');
  await expect(summary.locator('s')).toContainText('7');
  await expect(summary).toContainText('Pulsuz');
  await expect(summary.locator('[class*="total"]')).toContainText('60');
  await audit(page, 'checkout-free-delivery');

  await page.getByLabel(/razıyam/).check();
  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  await expect(page).toHaveURL(/\/odenis\/sandbox\//);
});
