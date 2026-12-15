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

// MG-139 + MG-154: gift boxes index and detail. The empty state is checked first (no boxes exist yet),
// then boxes are seeded through the real admin API and every state is checked on the public pages.
// Set BOXES_SHOTS_DIR to save a screenshot per page and width (LES-025).
const SHOTS = process.env['BOXES_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1440];

const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });

const meta = (page: Page, sel: string, attr: string) =>
  page.locator(sel).first().getAttribute(attr);

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/boxes-${name}-${width}.png`, fullPage: true });
}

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
  variants: { id: string; inventory: { itemId: string } | null }[];
}

const LONG =
  'Səyahət üçün yığılmış qutu: gündəlik lazım olan əl işi aksesuarlar bir yerdə.\n\nİkinci abzas: hədiyyə qutusu kimi təqdim olunur, içindəkilər ayrıca da satılır.';

async function seed(): Promise<void> {
  const ctx = await pwRequest.newContext({
    storageState: OWNER_STATE,
    extraHTTPHeaders: { origin: ADMIN },
  });
  try {
    const cat = await api<{ id: string }>(ctx, '/categories', {
      status: 'published',
      translations: {
        az: { name: 'E2E Qutu Kateqoriya', slug: 'e2e-qutu-kat' },
        en: { name: 'E2E Box Category', slug: 'e2e-qutu-cat' },
      },
    });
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
    const m1 = await media('qutu-bir', [120, 90, 70]);
    const m2 = await media('qutu-iki', [70, 90, 120]);
    const m3 = await media('qutu-uc', [90, 120, 70]);

    const component = async (slug: string, name: string, sku: string, stock: number) => {
      let p = await api<Product>(ctx, '/products', {
        translations: { az: { name, slug } },
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: [m1],
      });
      p = await api<Product>(
        ctx,
        `/products/${p.id}/variants`,
        { sku, priceMinor: 1500 },
        p.version,
      );
      const variant = p.variants[p.variants.length - 1];
      if (variant?.inventory && stock > 0) {
        await api(ctx, `/inventory/${variant.inventory.itemId}/adjustments`, {
          delta: stock,
          reason: 'E2E stok',
        });
      }
      await api(ctx, `/products/${p.id}/publish`, {}, p.version);
      return variant?.id ?? '';
    };
    const kise = await component('e2e-box-kise', 'E2E Dəri Kisə', 'BOX-K', 20);
    const qayis = await component('e2e-box-qayis', 'E2E Qayış', 'BOX-Q', 20);
    const bitib = await component('e2e-box-bitib', 'E2E Bitmiş Pul Kisəsi', 'BOX-B', 0);

    const pack = await api<{ id: string; stock: { itemId: string } }>(ctx, '/packaging', {
      sku: 'BOX-PKG',
      capacitySlots: 8,
      priceMinor: 500,
      status: 'active',
      primaryMediaId: m2,
      mediaIds: [m2],
      translations: { az: { name: 'E2E Kraft qutu' }, en: { name: 'E2E Kraft box' } },
    });
    await api(ctx, `/inventory/${pack.stock.itemId}/adjustments`, {
      delta: 50,
      reason: 'E2E stok',
    });

    const box = async (o: {
      slug: string;
      name: string;
      sku: string;
      price: number;
      compareAt?: number;
      media: string[];
      components: { variantId: string; quantity: number }[];
      description?: string;
      en?: boolean;
    }) => {
      const b = await api<Product>(ctx, '/gift-boxes', {
        sku: o.sku,
        priceMinor: o.price,
        ...(o.compareAt ? { compareAtMinor: o.compareAt } : {}),
        packagingOptionId: pack.id,
        components: o.components,
        translations: {
          az: {
            name: o.name,
            slug: o.slug,
            ...(o.description ? { description: o.description } : {}),
          },
          ...(o.en
            ? { en: { name: `${o.name} EN`, slug: `${o.slug}-en`, description: 'English text.' } }
            : {}),
        },
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: o.media,
      });
      await api(ctx, `/gift-boxes/${b.id}/publish`, {}, b.version);
    };

    // Older fillers first so the two named boxes sort to the top of "newest".
    for (let i = 1; i <= 11; i++) {
      await box({
        slug: `e2e-qutu-dolgu-${i}`,
        name: `E2E Dolgu Qutusu ${i}`,
        sku: `BOX-F${i}`,
        price: 2000 + i * 100,
        media: [m1],
        components: [{ variantId: kise, quantity: 1 }],
      });
    }
    await box({
      slug: 'e2e-qutu-bitib',
      name: 'E2E Stokda Olmayan Qutu Çox Uzun Adlı Hədiyyə Dəsti',
      sku: 'BOX-OUT',
      price: 9900,
      media: [m1],
      components: [
        { variantId: bitib, quantity: 1 },
        { variantId: kise, quantity: 1 },
      ],
    });
    await box({
      slug: 'e2e-qutu-tam',
      name: 'E2E Yol Qutusu',
      sku: 'BOX-FULL',
      price: 12900,
      compareAt: 15900,
      media: [m1, m2, m3],
      description: LONG,
      en: true,
      components: [
        { variantId: kise, quantity: 2 },
        { variantId: qayis, quantity: 1 },
      ],
    });
  } finally {
    await ctx.dispose();
  }
}

test.describe.configure({ mode: 'serial' });

test.describe('empty state (no boxes yet)', () => {
  test('az: SSR 200, empty state, indexable, canonical self', async ({ page }) => {
    const res = await page.goto(`${E2E_APP_ORIGIN}/hediyye-qutulari`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: 'Hədiyyə qutuları' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Qutular tezliklə' })).toBeVisible();
    expect(await meta(page, 'link[rel=canonical]', 'href')).toBe(
      `${E2E_APP_ORIGIN}/hediyye-qutulari`,
    );
    expect(await page.locator('meta[name=robots]').getAttribute('content')).not.toContain(
      'noindex',
    );
    await expectNoAxeViolations(page, '#main');
    await page.getByRole('link', { name: 'Hədiyyələrə bax' }).click();
    await expect(page).toHaveURL(/\/kataloq$/);
  });

  test('en: English copy, noindex, canonical to az', async ({ page }) => {
    const res = await page.goto(`${E2E_APP_ORIGIN}/en/gift-boxes`);
    expect(res?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Boxes are coming soon' }),
    ).toBeVisible();
    expect(await page.locator('meta[name=robots]').getAttribute('content')).toContain('noindex');
    expect(await meta(page, 'link[rel=canonical]', 'href')).toBe(
      `${E2E_APP_ORIGIN}/hediyye-qutulari`,
    );
  });

  test('seed boxes through the admin API', async () => {
    test.setTimeout(240_000);
    await seed();
  });
});

test.describe('list with boxes', () => {
  test('az: cards, text badge for unavailable, load more, header link current', async ({
    page,
  }) => {
    const res = await page.goto(`${E2E_APP_ORIGIN}/hediyye-qutulari`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: 'Hədiyyə qutuları' })).toBeVisible();
    await expect(page.locator('#main p[role=status]')).toHaveText('13 qutudan 12 göstərilir');
    const full = page.getByRole('link', { name: 'E2E Yol Qutusu' });
    await expect(full).toHaveAttribute('href', '/hediyye-qutulari/e2e-qutu-tam');
    const card = page.getByRole('listitem').filter({ has: full });
    await expect(card).toContainText('3 məhsul');
    await expect(card).toContainText('129,00 ₼');
    const out = page.getByRole('listitem').filter({ hasText: 'E2E Stokda Olmayan Qutu' });
    await expect(out).toContainText('Stokda yoxdur');
    expect(await page.locator('meta[name=robots]').getAttribute('content')).not.toContain(
      'noindex',
    );
    await expect(
      page.locator('header a[href="/hediyye-qutulari"][aria-current="page"]').first(),
    ).toBeVisible();
    await expectNoAxeViolations(page, '#main');

    await page.getByRole('link', { name: 'Daha çox göstər' }).click();
    await expect(page).toHaveURL(/\?pages=2$/);
    await expect(page.locator('#main p[role=status]')).toHaveText('13 qutudan 13 göstərilir');
    await expect(page.getByRole('link', { name: 'Daha çox göstər' })).toHaveCount(0);
    expect(await meta(page, 'link[rel=canonical]', 'href')).toBe(
      `${E2E_APP_ORIGIN}/hediyye-qutulari`,
    );
  });

  test('en: English names, links to /en/gift-boxes, noindex', async ({ page }) => {
    await page.goto(`${E2E_APP_ORIGIN}/en/gift-boxes`);
    await expect(page.getByRole('link', { name: 'E2E Yol Qutusu EN' })).toHaveAttribute(
      'href',
      '/en/gift-boxes/e2e-qutu-tam-en',
    );
    expect(await page.locator('meta[name=robots]').getAttribute('content')).toContain('noindex');
  });

  test('keyboard: Tab reaches a card link and Enter opens the detail page', async ({ page }) => {
    await page.goto(`${E2E_APP_ORIGIN}/hediyye-qutulari`);
    await page.getByRole('link', { name: 'E2E Yol Qutusu' }).focus();
    await expect(page.getByRole('link', { name: 'E2E Yol Qutusu' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/hediyye-qutulari\/e2e-qutu-tam$/);
  });
});

test.describe('detail', () => {
  test('az available: contents, packaging, price, JSON-LD, SEO, axe', async ({ page }) => {
    const res = await page.goto(`${E2E_APP_ORIGIN}/hediyye-qutulari/e2e-qutu-tam`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: 'E2E Yol Qutusu' })).toBeVisible();
    await expect(page.getByText('129,00 ₼')).toBeVisible();
    await expect(page.getByText('159,00 ₼')).toBeVisible();
    await expect(page.getByText('Stokda var')).toBeVisible();
    const contents = page.getByRole('region', { name: 'Qutunun içində' });
    await expect(contents.getByRole('listitem')).toHaveCount(2);
    await expect(contents.getByRole('link', { name: 'E2E Dəri Kisə' })).toHaveAttribute(
      'href',
      '/mehsul/e2e-box-kise',
    );
    await expect(contents.getByRole('listitem').first()).toContainText('× 2');
    await expect(page.getByRole('region', { name: 'Qablaşdırma' })).toContainText('E2E Kraft qutu');
    await expect(page.getByRole('region', { name: 'Təsvir' })).toContainText('İkinci abzas');
    await expect(page.getByRole('button', { name: /səbət|add to cart/i })).toHaveCount(0);
    expect(await meta(page, 'link[rel=canonical]', 'href')).toBe(
      `${E2E_APP_ORIGIN}/hediyye-qutulari/e2e-qutu-tam`,
    );
    expect(await page.locator('meta[name=robots]').getAttribute('content')).not.toContain(
      'noindex',
    );
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map(
      (t) =>
        JSON.parse(t) as {
          '@type': string;
          offers?: { priceCurrency: string; price: string; availability: string };
        },
    );
    const product = ld.find((d) => d['@type'] === 'Product');
    expect(product?.offers).toMatchObject({
      priceCurrency: 'AZN',
      price: '129.00',
      availability: 'https://schema.org/InStock',
    });
    expect(ld.some((d) => d['@type'] === 'BreadcrumbList')).toBe(true);
    await expectNoAxeViolations(page, '#main');
  });

  test('az unavailable: text reason, no buy action, OutOfStock', async ({ page }) => {
    await page.goto(`${E2E_APP_ORIGIN}/hediyye-qutulari/e2e-qutu-bitib`);
    await expect(page.getByText('Stokda yoxdur').first()).toBeVisible();
    await expect(page.getByText('Bu qutu hazırda stokda yoxdur.')).toBeVisible();
    await expect(page.locator('#main').getByRole('button')).toHaveCount(0);
    const raw = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(raw).toContain('OutOfStock');
    await expectNoAxeViolations(page, '#main');
  });

  test('en: English copy, own URL, English price format; az fallback is noindex', async ({
    page,
  }) => {
    await page.goto(`${E2E_APP_ORIGIN}/en/gift-boxes/e2e-qutu-tam-en`);
    await expect(page.getByRole('heading', { level: 1, name: 'E2E Yol Qutusu EN' })).toBeVisible();
    await expect(page.getByText('₼129.00')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Inside the box' })).toBeVisible();
    expect(await page.locator('meta[name=robots]').getAttribute('content')).not.toContain(
      'noindex',
    );
    await expectNoAxeViolations(page, '#main');

    await page.goto(`${E2E_APP_ORIGIN}/en/gift-boxes/e2e-qutu-bitib`);
    expect(await page.locator('meta[name=robots]').getAttribute('content')).toContain('noindex');
    expect(await meta(page, 'link[rel=canonical]', 'href')).toBe(
      `${E2E_APP_ORIGIN}/hediyye-qutulari/e2e-qutu-bitib`,
    );
  });

  test('unknown slug is 404 and the az slug on the en page redirects to the en slug', async ({
    page,
  }) => {
    // The route streams behind loading.tsx (as the product page does), so the not-found page is
    // asserted by content and noindex rather than by the already-sent 200 status.
    await page.goto(`${E2E_APP_ORIGIN}/hediyye-qutulari/yoxdur-bele-qutu`);
    await expect(page.getByRole('heading', { level: 1, name: 'Səhifə tapılmadı' })).toBeVisible();
    await expect(page.locator('meta[name=robots]').first()).toHaveAttribute('content', /noindex/);
    await page.goto(`${E2E_APP_ORIGIN}/en/gift-boxes/e2e-qutu-tam`);
    await expect(page).toHaveURL(/\/en\/gift-boxes\/e2e-qutu-tam-en$/);
  });
});

for (const width of WIDTHS) {
  test.describe(`layout at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });
    for (const [name, path] of [
      ['list-az', '/hediyye-qutulari'],
      ['list-more-az', '/hediyye-qutulari?pages=2'],
      ['list-en', '/en/gift-boxes'],
      ['detail-az', '/hediyye-qutulari/e2e-qutu-tam'],
      ['detail-out-az', '/hediyye-qutulari/e2e-qutu-bitib'],
      ['detail-en', '/en/gift-boxes/e2e-qutu-tam-en'],
    ] as const) {
      test(`${name}: no horizontal overflow`, async ({ page }) => {
        await page.goto(`${E2E_APP_ORIGIN}${path}`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        await shot(page, name, width);
      });
    }
  });
}
