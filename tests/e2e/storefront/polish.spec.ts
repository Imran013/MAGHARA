import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  expect,
  request as pwRequest,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';
import { ADMIN, OWNER_STATE, expectNoAxeViolations } from '../helpers';
import { solidPng } from '../helpers/png';

// MG-163: no underlines, unclipped filter focus rings and facet counts, club cursor on cards.
// POLISH_SHOTS_DIR saves screenshots.
const SHOTS = process.env['POLISH_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1280, 1440];
const SHOT_WIDTHS = [320, 375, 768, 1024, 1440];
const LIST = `${E2E_APP_ORIGIN}/kataloq/e2e-cila`;
const PATHS = [
  '/az',
  '/en',
  '/kataloq',
  '/kataloq/e2e-cila',
  '/mehsul/e2e-cila-1',
  '/hediyye-qutulari',
  '/hediyye-tap',
  '/oz-qutunu-yarat',
  '/az/hesab/daxil-ol',
  '/az/hesab/qeydiyyat',
  '/az/hesab/sifre-berpasi',
  '/haqqimizda',
  '/elaqe',
  '/catdirilma',
  '/qaytarma-ve-deyisme',
  '/mexfilik-siyaseti',
  '/istifade-sertleri',
  '/yoxdur-bele-sehife',
];

interface Entity {
  id: string;
  version: number;
  variants: { inventory: { itemId: string } | null }[];
}

async function api(ctx: APIRequestContext, path: string, data: unknown, version?: number) {
  const res = await ctx.post(`${ADMIN}/api/v1/admin${path}`, {
    data,
    headers: {
      'idempotency-key': randomUUID(),
      ...(version === undefined ? {} : { 'if-match': `"${version}"` }),
    },
  });
  if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
  return (await res.json()) as Entity;
}

test.describe.configure({ mode: 'serial' });

test('seed brands and products', async () => {
  test.setTimeout(240_000);
  const ctx = await pwRequest.newContext({
    storageState: OWNER_STATE,
    extraHTTPHeaders: { origin: ADMIN },
  });
  const category = await api(ctx, '/categories', {
    status: 'published',
    translations: { az: { name: 'E2E Cila', slug: 'e2e-cila' } },
  });
  const up = await ctx.post(`${ADMIN}/api/v1/admin/media`, {
    multipart: {
      file: { name: 'cila.png', mimeType: 'image/png', buffer: solidPng(600, 750, [120, 90, 70]) },
      altAz: 'E2E cila',
    },
  });
  const media = ((await up.json()) as { id: string }).id;
  for (let i = 1; i <= 10; i++) {
    const brand = await api(ctx, '/brands', { name: `E2E Brend ${i}`, slug: `e2e-brend-${i}` });
    let p = await api(ctx, '/products', {
      translations: { az: { name: `E2E Cila ${i}`, slug: `e2e-cila-${i}` } },
      brandId: brand.id,
      categoryIds: [category.id],
      primaryCategoryId: category.id,
      media: [media],
    });
    p = await api(
      ctx,
      `/products/${p.id}/variants`,
      { sku: `CILA-${i}`, priceMinor: 1000 * i },
      p.version,
    );
    await api(ctx, `/inventory/${p.variants[0]?.inventory?.itemId}/adjustments`, {
      delta: 5,
      reason: 'E2E stok',
    });
    await api(ctx, `/products/${p.id}/publish`, {}, p.version);
  }
  await ctx.dispose();
});

const underlined = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((e) => getComputedStyle(e).textDecorationLine.includes('underline'))
      .map((e) => `${e.tagName} ${e.textContent?.slice(0, 40)}`),
  );

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize()?.width}.png` });
}

test('storefront pages: no underline at rest, hover or focus; axe clean', async ({ page }) => {
  test.setTimeout(240_000);
  for (const path of PATHS) {
    await page.goto(`${E2E_APP_ORIGIN}${path}`);
    await expect(page.locator('h1').first(), path).toBeVisible();
    expect(await underlined(page), path).toEqual([]);
    const targets = page.locator('#main a:visible, #main button:visible');
    for (let i = 0; i < Math.min(await targets.count(), 12); i++) {
      await targets.nth(i).focus();
      await targets.nth(i).hover({ force: true });
      expect(await underlined(page), `${path} target ${i}`).toEqual([]);
    }
    await page.mouse.move(0, 0);
    await expectNoAxeViolations(page, '#main');
    for (const width of SHOT_WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await shot(page, path.replaceAll('/', '_'));
    }
  }
});

test('filters: focus rings and counts are not clipped', async ({ page }) => {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(LIST);
    if (width < 1024) await page.getByRole('button', { name: /^Filtrlər/ }).click();
    const aside = page.locator('#filters');
    for (const target of [aside.getByRole('checkbox').first(), aside.locator('#f-pmin')]) {
      await target.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(target).toBeFocused();
      // The 5px ring (3px outline + 2px offset) must fit inside every clipping ancestor.
      const room = await target.evaluate((el) => {
        const drawn = el.matches('[type=checkbox]') ? (el.nextElementSibling as Element) : el;
        const r = drawn.getBoundingClientRect();
        let min = Infinity;
        for (let p = drawn.parentElement; p && p.id !== 'filters'; p = p.parentElement) {
          if (getComputedStyle(p).overflowX === 'visible') continue;
          const c = p.getBoundingClientRect();
          min = Math.min(min, r.left - c.left, c.right - r.right);
        }
        return min;
      });
      expect(room, `ring room at ${width}`).toBeGreaterThanOrEqual(5);
      await shot(
        page,
        target === undefined ? 'x' : (await target.getAttribute('id')) ? 'price' : 'brand',
      );
    }
    const gap = await aside.getByRole('list').evaluate((ul) => {
      const right = ul.getBoundingClientRect().left + ul.clientWidth;
      const counts = [...ul.querySelectorAll('label > span:last-child')];
      return Math.min(...counts.map((c) => right - c.getBoundingClientRect().right));
    });
    expect(gap, `count gap at ${width}`).toBeGreaterThanOrEqual(12);
  }
});

test('product cards use the club cursor', async ({ page }) => {
  await page.goto(LIST);
  const link = page.locator('#main h3 a').first();
  await link.hover();
  expect(await link.evaluate((e) => getComputedStyle(e).cursor)).toContain('stone-tool');
  await shot(page, 'card-hover');
});
