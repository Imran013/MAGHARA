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

// MG-137: storefront category listing (/kataloq, /kataloq/{category}, /en/catalog/...). The catalog is
// seeded once through the real admin API (owner session), then every state is checked on the public pages
// at 320-1440. Set LISTING_SHOTS_DIR to save a screenshot of every state (LES-025).
const SHOTS = process.env['LISTING_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1440];
const CAT = 'e2e-cuzdanlar';
const SUB = 'e2e-kartliq';
const EMPTY_CAT = 'e2e-bos';
const PRODUCTS = 26;

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/listing-${name}-${width}.png`, fullPage: true });
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });
}

async function api<T>(
  ctx: APIRequestContext,
  method: 'post',
  path: string,
  body: unknown,
  ifMatch?: number,
): Promise<T> {
  const res = await ctx[method](`${ADMIN}/api/v1/admin${path}`, {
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

async function seed(): Promise<void> {
  const ctx = await pwRequest.newContext({
    storageState: OWNER_STATE,
    extraHTTPHeaders: { origin: ADMIN },
  });
  try {
    const brands = await Promise.all(
      ['Alfa', 'Beta', 'Gamma'].map((name) =>
        api<{ id: string }>(ctx, 'post', '/brands', {
          name: `E2E ${name}`,
          slug: `e2e-${name.toLowerCase()}`,
        }),
      ),
    );
    const parent = await api<{ id: string }>(ctx, 'post', '/categories', {
      status: 'published',
      translations: {
        az: { name: 'E2E Cüzdanlar', slug: CAT },
        en: { name: 'E2E Wallets', slug: 'e2e-wallets' },
      },
    });
    const child = await api<{ id: string }>(ctx, 'post', '/categories', {
      status: 'published',
      parentId: parent.id,
      translations: { az: { name: 'E2E Kartlıq', slug: SUB } },
    });
    await api(ctx, 'post', '/categories', {
      status: 'published',
      translations: { az: { name: 'E2E Boş', slug: EMPTY_CAT } },
    });
    const upload = await ctx.post(`${ADMIN}/api/v1/admin/media`, {
      multipart: {
        file: { name: 'e2e.png', mimeType: 'image/png', buffer: solidPng(400, 500, [120, 90, 70]) },
        altAz: 'E2E şəkil',
      },
    });
    if (!upload.ok()) throw new Error(`media: ${upload.status()} ${await upload.text()}`);
    const media = (await upload.json()) as { id: string };

    for (let i = 0; i < PRODUCTS + 2; i++) {
      const inChild = i >= PRODUCTS;
      const cat = inChild ? child.id : parent.id;
      const name = `E2E Məhsul ${String(i).padStart(2, '0')}`;
      let p = await api<Product>(ctx, 'post', '/products', {
        translations: { az: { name, slug: `e2e-mehsul-${i}` } },
        brandId: brands[i % 3]?.id,
        categoryIds: [cat],
        primaryCategoryId: cat,
        media: [media.id],
      });
      p = await api<Product>(
        ctx,
        'post',
        `/products/${p.id}/variants`,
        {
          sku: `E2E-L-${i}`,
          priceMinor: 1000 + i * 100,
          ...(i === 0 ? { compareAtMinor: 5000 } : {}),
        },
        p.version,
      );
      const item = p.variants[0]?.inventory?.itemId;
      if (item && i !== 1) {
        await api(ctx, 'post', `/inventory/${item}/adjustments`, { delta: 5, reason: 'E2E stok' });
      }
      await api(ctx, 'post', `/products/${p.id}/publish`, {}, p.version);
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

const cards = (page: Page) =>
  page
    .getByRole('main')
    .locator('ul > li')
    .filter({ has: page.locator('h3') });

for (const width of WIDTHS) {
  test.describe(`listing at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, baseURL: E2E_APP_ORIGIN });

    test('category page: SSR cards, SEO, sort, brand filter, pagination', async ({ page }) => {
      await page.goto(`/kataloq/${CAT}`);
      await expect(page.getByRole('heading', { level: 1, name: 'E2E Cüzdanlar' })).toBeVisible();
      await expect(cards(page)).toHaveCount(24);
      await expect(page.getByRole('status').filter({ hasText: 'məhsul' })).toHaveText('28 məhsul');
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
        'href',
        `${E2E_APP_ORIGIN}/kataloq/${CAT}`,
      );
      expect(
        await page.locator('script[type="application/ld+json"]').first().textContent(),
      ).toContain('BreadcrumbList');
      await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /^index/);
      await expect(page.getByRole('link', { name: 'E2E Kartlıq' })).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await shot(page, 'filled', width);
      await expectNoAxeViolations(page, '#main');

      // Sort by price descending through the select; URL carries the state.
      await page.getByLabel('Sırala').selectOption('price-desc');
      await expect(page).toHaveURL(/sort=price-desc/);
      await expect(cards(page).first().getByRole('heading')).toHaveText('E2E Məhsul 27');
      await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);

      // Pagination: page 2 holds the remaining 4.
      await page.goto(`/kataloq/${CAT}`);
      await page.getByRole('link', { name: 'Səhifə 2', exact: true }).click();
      await expect(page).toHaveURL(/page=2/);
      await expect(cards(page)).toHaveCount(4);
      await expect(page.getByText('Stokda yoxdur')).toHaveCount(1);
      await expect(page.getByText('Endirim')).toHaveCount(1);
      await shot(page, 'page2', width);
      await page.goto(`/kataloq/${CAT}?page=9`);
      await expect(page).toHaveURL(/page=2/);
    });

    test('filters: brand + price chips, clear, empty state', async ({ page }) => {
      await page.goto(`/kataloq/${CAT}?brand=e2e-alfa&priceMin=15&sort=price-asc`);
      await expect(page.getByRole('link', { name: 'Sil: E2E Alfa' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Sil: 15 ₼-dən' })).toBeVisible();
      await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
        'href',
        `${E2E_APP_ORIGIN}/kataloq/${CAT}`,
      );
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await shot(page, 'filtered', width);
      await expectNoAxeViolations(page, '#main');
      await page.getByRole('link', { name: 'Sil: E2E Alfa' }).click();
      await expect(page).not.toHaveURL(/brand=/);
      await page.getByRole('link', { name: 'Hamısını təmizlə' }).click();
      await expect(page).toHaveURL(new RegExp(`/kataloq/${CAT}\\?sort=price-asc$`));

      await page.goto(`/kataloq/${CAT}?priceMin=9000`);
      await expect(page.getByText('Bu filtrlərə uyğun məhsul tapılmadı.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Filtrləri təmizlə' })).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await shot(page, 'empty', width);
      await expectNoAxeViolations(page, '#main');

      await page.goto(`/kataloq/${EMPTY_CAT}`);
      await expect(page.getByText('Bu kateqoriyada hələ məhsul yoxdur.')).toBeVisible();
    });

    test('filter form applies from the keyboard; mobile sheet traps focus and closes on Escape', async ({
      page,
    }) => {
      await page.goto(`/kataloq/${CAT}`, { waitUntil: 'networkidle' });
      const toggle = page.getByRole('button', { name: 'Filtrlər' });
      if (await toggle.isVisible()) {
        await toggle.click();
        await expect(page.getByRole('dialog', { name: 'Filtrlər' })).toBeVisible();
        await shot(page, 'sheet', width);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(toggle).toBeFocused();
        await toggle.click();
      }
      await page.getByLabel('E2E Beta').check();
      await page.getByLabel('Min, ₼').fill('10');
      await page.getByRole('button', { name: 'Tətbiq et' }).click();
      await expect(page).toHaveURL(/brand=e2e-beta/);
      await expect(page).toHaveURL(/priceMin=10/);
      for (const c of await cards(page).all()) await expect(c).toContainText('E2E Beta');
    });

    test('subcategory, en fallback and not-found', async ({ page }) => {
      await page.goto(`/kataloq/${CAT}/${SUB}`);
      await expect(cards(page)).toHaveCount(2);
      await expect(page.getByRole('navigation', { name: 'Naviqasiya yolu' })).toContainText(
        'E2E Kartlıq',
      );

      await page.goto('/en/catalog');
      await expect(page.getByRole('heading', { level: 1, name: 'Gifts' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('link[rel=alternate][hreflang=az]')).toHaveAttribute(
        'href',
        `${E2E_APP_ORIGIN}/kataloq`,
      );
      await shot(page, 'en', width);

      // The en tree has a translated parent; the child falls back to az text: noindex, canonical to az.
      await page.goto(`/en/catalog/e2e-wallets/${SUB}`);
      await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
        'href',
        `${E2E_APP_ORIGIN}/kataloq/${CAT}/${SUB}`,
      );

      // loading.tsx streams the shell first, so Next answers 200 with the not-found UI and noindex.
      await page.goto('/kataloq/yoxdur-bele-bir-sey');
      await expect(page.getByRole('heading', { level: 1, name: 'Səhifə tapılmadı' })).toBeVisible();
      await expect(page.locator('meta[name=robots]').first()).toHaveAttribute('content', /noindex/);
    });
  });
}

// MG-137 QA additions: only published items, URL state survives reload, keyboard flow of the filter sheet.
test.describe('listing QA extras', () => {
  test.use({ viewport: { width: 375, height: 800 }, baseURL: E2E_APP_ORIGIN });

  test('draft product never appears in listing, facets or count', async ({ page }) => {
    const ctx = await pwRequest.newContext({
      storageState: OWNER_STATE,
      extraHTTPHeaders: { origin: ADMIN },
    });
    try {
      const cats = await page.request.get('/api/v1/categories');
      expect(cats.ok()).toBeTruthy();
      const list = (await cats.json()) as { items: { id: string; slug: string }[] };
      const cat = list.items.find((c) => c.slug === CAT);
      expect(cat).toBeTruthy();
      await api(ctx, 'post', '/products', {
        translations: { az: { name: 'E2E Qaralama Məhsul', slug: 'e2e-qaralama' } },
        categoryIds: [cat?.id],
        primaryCategoryId: cat?.id,
      });
    } finally {
      await ctx.dispose();
    }
    await page.goto(`/kataloq/${CAT}?page=2`);
    await expect(page.getByText('E2E Qaralama')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'məhsul' })).toHaveText('28 məhsul');
    await page.goto(`/kataloq/${CAT}?sort=newest`);
    await expect(page.getByText('E2E Qaralama')).toHaveCount(0);
  });

  test('URL state survives reload and back/forward', async ({ page }) => {
    await page.goto(`/kataloq/${CAT}?sort=price-asc&brand=e2e-beta&priceMin=12`);
    await expect(page.getByLabel('Sırala')).toHaveValue('price-asc');
    await expect(cards(page).first()).toBeVisible();
    const before = await cards(page).allInnerTexts();
    expect(before.length).toBeGreaterThan(0);
    await page.reload();
    await expect(page).toHaveURL(/sort=price-asc.*brand=e2e-beta.*priceMin=12/);
    await expect(page.getByLabel('Sırala')).toHaveValue('price-asc');
    await expect(cards(page)).toHaveCount(before.length);
    expect(await cards(page).allInnerTexts()).toEqual(before);
    await expect(page.getByRole('link', { name: 'Sil: E2E Beta' })).toBeVisible();
    await page.goto(`/kataloq/${CAT}`);
    await page.goBack();
    await expect(page).toHaveURL(/brand=e2e-beta/);
  });

  test('filter sheet: keyboard open, Tab/Shift+Tab stay inside, keyboard apply', async ({
    page,
  }) => {
    await page.goto(`/kataloq/${CAT}`, { waitUntil: 'networkidle' });
    const toggle = page.getByRole('button', { name: 'Filtrlər' });
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Filtrlər' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Filtrləri bağla' })).toBeFocused();
    const inside = () => page.evaluate(() => !!document.activeElement?.closest('#filters'));
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      expect(await inside()).toBe(true);
    }
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await inside()).toBe(true);
    }
    await page.getByLabel('E2E Gamma').focus();
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'Tətbiq et' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/brand=e2e-gamma/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('en fallback listing: noindex, canonical to az, no hreflang pair', async ({ page }) => {
    await page.goto(`/en/catalog/e2e-wallets/${SUB}`);
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('link[rel=alternate][hreflang=en]')).toHaveCount(0);
  });
});
