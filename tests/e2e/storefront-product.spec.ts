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
import { ADMIN, OWNER_STATE, expectNoAxeViolations } from './helpers';
import { solidPng } from './helpers/png';

// MG-138: storefront product page (/mehsul/{slug}, /en/product/{slug}). Products are seeded through the
// real admin API, then every state is checked on the public pages at 320-1440. Set PRODUCT_SHOTS_DIR to
// save a screenshot of each state (LES-025).
const SHOTS = process.env['PRODUCT_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1440];

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/product-${name}-${width}.png`, fullPage: true });
}

const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });

async function api<T>(
  ctx: APIRequestContext,
  path: string,
  body: unknown,
  ifMatch?: number,
): Promise<T> {
  const res = await ctx.post(`${ADMIN}/api/v1/admin${path}`, {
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
interface Attribute {
  id: string;
  version: number;
  options: { id: string; code: string }[];
}

const LONG =
  'Əl işi dəri kisə: qalın tikiş, metal fitinqlər və uzun ömürlü astar. Gündəlik istifadə üçün nəzərdə tutulub.\n\nİkinci abzas: baxım üçün quru parça ilə silin, birbaşa günəşdən qoruyun.';

async function seed(): Promise<void> {
  const ctx = await pwRequest.newContext({
    storageState: OWNER_STATE,
    extraHTTPHeaders: { origin: ADMIN },
  });
  try {
    const brand = await api<{ id: string }>(ctx, '/brands', {
      name: 'E2E Pdp Brend',
      slug: 'e2e-pdp-brend',
    });
    const cat = await api<{ id: string }>(ctx, '/categories', {
      status: 'published',
      translations: {
        az: { name: 'E2E Pdp Kateqoriya', slug: 'e2e-pdp-kat' },
        en: { name: 'E2E Pdp Category', slug: 'e2e-pdp-cat' },
      },
    });
    let size = await api<Attribute>(ctx, '/attributes', {
      code: 'e2e_pdp_olcu',
      type: 'single_select',
      isVariantAxis: true,
      showOnPdp: true,
      translations: { az: { name: 'Ölçü' }, en: { name: 'Size' } },
    });
    for (const code of ['m40', 'm42', 'm44']) {
      size = await api<Attribute>(
        ctx,
        `/attributes/${size.id}/options`,
        { code, translations: { az: { label: code.slice(1) }, en: { label: code.slice(1) } } },
        size.version,
      );
    }
    const opt = (code: string) => size.options.find((o) => o.code === code)?.id ?? '';
    const media = async (name: string, rgb: [number, number, number]) => {
      const up = await ctx.post(`${ADMIN}/api/v1/admin/media`, {
        multipart: {
          file: { name: `${name}.png`, mimeType: 'image/png', buffer: solidPng(600, 750, rgb) },
          altAz: `E2E ${name}`,
        },
      });
      if (!up.ok()) throw new Error(`media: ${up.status()} ${await up.text()}`);
      return ((await up.json()) as { id: string }).id;
    };
    const m1 = await media('bir', [120, 90, 70]);
    const m2 = await media('iki', [70, 90, 120]);
    const m3 = await media('uc', [90, 120, 70]);

    interface Spec {
      slug: string;
      name: string;
      media: string[];
      variants: { sku: string; price: number; compareAt?: number; stock: number; axis?: string }[];
      en?: boolean;
      description?: string;
      publish?: boolean;
    }
    const specs: Spec[] = [
      {
        slug: 'e2e-pdp-stokda',
        name: 'E2E Dəri Kisə',
        media: [m1, m2, m3],
        variants: [{ sku: 'PDP-A', price: 4990, stock: 5 }],
        description: LONG,
        en: true,
      },
      {
        slug: 'e2e-pdp-endirim',
        name: 'E2E Endirimli Qayış',
        media: [m1],
        variants: [{ sku: 'PDP-B', price: 3990, compareAt: 5990, stock: 4 }],
      },
      {
        slug: 'e2e-pdp-variant',
        name: 'E2E Çoxvariantlı Çanta',
        media: [m2, m3],
        description: LONG,
        en: true,
        variants: [
          { sku: 'PDP-V40', price: 5000, stock: 3, axis: 'm40' },
          { sku: 'PDP-V42', price: 7000, compareAt: 9000, stock: 0, axis: 'm42' },
          { sku: 'PDP-V44', price: 6000, stock: 2, axis: 'm44' },
        ],
      },
      {
        slug: 'e2e-pdp-bitib',
        name: 'E2E Stokda Olmayan Pul Kisəsi Çox Uzun Adlı Məhsul',
        media: [m1],
        variants: [{ sku: 'PDP-D', price: 2500, stock: 0 }],
      },
      {
        slug: 'e2e-pdp-qaralama',
        name: 'E2E Qaralama',
        media: [],
        variants: [{ sku: 'PDP-F', price: 1000, stock: 1 }],
        publish: false,
      },
    ];
    for (const s of specs) {
      let p = await api<Product>(ctx, '/products', {
        translations: {
          az: {
            name: s.name,
            slug: s.slug,
            ...(s.description ? { description: s.description } : {}),
          },
          ...(s.en
            ? { en: { name: `${s.name} EN`, slug: `${s.slug}-en`, description: 'English text.' } }
            : {}),
        },
        brandId: brand.id,
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: s.media,
      });
      for (const v of s.variants) {
        p = await api<Product>(
          ctx,
          `/products/${p.id}/variants`,
          {
            sku: v.sku,
            priceMinor: v.price,
            ...(v.compareAt ? { compareAtMinor: v.compareAt } : {}),
            ...(v.axis ? { axisValues: { [size.id]: opt(v.axis) } } : {}),
          },
          p.version,
        );
        const item = p.variants[p.variants.length - 1]?.inventory?.itemId;
        if (item && v.stock > 0) {
          await api(ctx, `/inventory/${item}/adjustments`, { delta: v.stock, reason: 'E2E stok' });
        }
      }
      if (s.publish !== false) await api(ctx, `/products/${p.id}/publish`, {}, p.version);
    }
  } finally {
    await ctx.dispose();
  }
}

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  test.setTimeout(180_000);
  await seed();
});

for (const width of WIDTHS) {
  test.describe(`product page at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, baseURL: E2E_APP_ORIGIN });

    test('in stock: SSR, gallery, SEO, JSON-LD', async ({ page }) => {
      await page.goto('/mehsul/e2e-pdp-stokda');
      await expect(page.getByRole('heading', { level: 1, name: 'E2E Dəri Kisə' })).toBeVisible();
      await expect(page.getByText('49,90 ₼')).toBeVisible();
      await expect(page.getByText('Stokda var')).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: 'Təsvir' })).toBeVisible();
      await expect(page.getByText('İkinci abzas')).toBeVisible();
      // No cart yet: no quantity or add-to-cart control.
      await expect(page.getByRole('button', { name: /Səbətə/ })).toHaveCount(0);
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
        'href',
        `${E2E_APP_ORIGIN}/mehsul/e2e-pdp-stokda`,
      );
      await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /^index/);
      const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
      expect(ld.join('')).toContain('"priceCurrency":"AZN"');
      expect(ld.join('')).toContain('https://schema.org/InStock');
      expect(ld.join('')).toContain('BreadcrumbList');
      await expect(page.getByRole('navigation', { name: 'Naviqasiya yolu' })).toContainText(
        'E2E Pdp Kateqoriya',
      );
      await expect(page.getByText('1 / 3')).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await shot(page, 'instock', width);
      await expectNoAxeViolations(page, '#main');
    });

    test('on sale shows old price and Endirim', async ({ page }) => {
      await page.goto('/mehsul/e2e-pdp-endirim');
      await expect(page.getByText('39,90 ₼')).toBeVisible();
      await expect(page.locator('s')).toContainText('59,90 ₼');
      await expect(page.getByText('Endirim', { exact: true })).toBeVisible();
      // Single-image gallery must not collapse into the thumbnail column on desktop.
      const stage = await page.locator('main img').first().boundingBox();
      expect(stage?.width ?? 0).toBeGreaterThan(Math.min(width - 48, 400) * 0.6);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await shot(page, 'sale', width);
      await expectNoAxeViolations(page, '#main');
    });

    test('variants update price and availability; out-of-stock variant is flagged', async ({
      page,
    }) => {
      await page.goto('/mehsul/e2e-pdp-variant', { waitUntil: 'networkidle' });
      const group = page.getByRole('group', { name: 'Ölçü' });
      await expect(group.getByRole('radio')).toHaveCount(3);
      await expect(page.getByText('50,00 ₼')).toBeVisible();
      const live = page.locator('[aria-live=polite][aria-atomic=true]');
      await expect(live).toBeVisible();
      const heightBefore = (await live.boundingBox())?.height;
      await group.getByRole('radio').nth(2).click();
      await expect(page.getByText('60,00 ₼')).toBeVisible();
      await group.getByRole('radio').nth(1).click();
      await expect(page.getByText('70,00 ₼')).toBeVisible();
      await expect(page.locator('s')).toContainText('90,00 ₼');
      await expect(live).toContainText('Stokda yoxdur');
      expect((await live.boundingBox())?.height).toBe(heightBefore);
      await shot(page, 'variant-out', width);
      await expectNoAxeViolations(page, '#main');
      // Keyboard: arrows move the selection inside the radio group.
      await group.getByRole('radio').first().focus();
      await page.keyboard.press('ArrowRight');
      await expect(group.getByRole('radio').nth(1)).toBeChecked();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByText('60,00 ₼')).toBeVisible();
      await expect(live).toContainText('Stokda var');
    });

    test('out of stock', async ({ page }) => {
      await page.goto('/mehsul/e2e-pdp-bitib');
      await expect(page.getByText('Stokda yoxdur')).toBeVisible();
      await expect(page.getByText('25,00 ₼')).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await shot(page, 'out', width);
      await expectNoAxeViolations(page, '#main');
    });

    test('en: translated page is indexable; unpublished and unknown are 404', async ({ page }) => {
      await page.goto('/en/product/e2e-pdp-variant-en');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.getByRole('group', { name: 'Size' })).toBeVisible();
      await expect(page.getByText('₼50.00')).toBeVisible();
      await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /^index/);
      await expect(page.locator('link[rel=alternate][hreflang=az]')).toHaveAttribute(
        'href',
        `${E2E_APP_ORIGIN}/mehsul/e2e-pdp-variant`,
      );
      await shot(page, 'en', width);
      await expectNoAxeViolations(page, '#main');

      // No English translation: az text, noindex, canonical to the az page.
      await page.goto('/en/product/e2e-pdp-endirim');
      await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
        'href',
        `${E2E_APP_ORIGIN}/mehsul/e2e-pdp-endirim`,
      );

      for (const path of [
        '/mehsul/e2e-pdp-qaralama',
        '/mehsul/yoxdur-belə-bir-sey',
        '/en/product/nope',
      ]) {
        await page.goto(path);
        await expect(
          page.getByRole('heading', { level: 1, name: /tapılmadı|not found/i }),
        ).toBeVisible();
        await expect(page.locator('meta[name=robots]').first()).toHaveAttribute(
          'content',
          /noindex/,
        );
      }
    });
  });
}

test.describe('product gallery', () => {
  test.use({ viewport: { width: 1280, height: 900 }, baseURL: E2E_APP_ORIGIN });

  test('thumbnails move the gallery and update the counter', async ({ page }) => {
    await page.goto('/mehsul/e2e-pdp-stokda', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Şəkil 3 / 3' }).click();
    await expect(page.getByText('3 / 3')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Şəkil 3 / 3' })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });
});
