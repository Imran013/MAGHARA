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
import { ADMIN, OWNER_STATE, expectNoAxeViolations, ownClientIp } from './helpers';
import { solidPng } from './helpers/png';

// MG-159: the custom box builder against the real API. Seeded data is unpublished afterwards so the
// later storefront specs see the catalog they expect. Set BOX_SHOTS_DIR to save screenshots (LES-025).
const SHOTS = process.env['BOX_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1440];

interface Entity {
  id: string;
  version: number;
  variants: { inventory: { itemId: string } | null }[];
  options: { id: string; code: string }[];
  stock: { itemId: string };
}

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

const owner = () =>
  pwRequest.newContext({ storageState: OWNER_STATE, extraHTTPHeaders: { origin: ADMIN } });

let smallStock = '';
let bigStock = '';
const cleanup: { path: string; status?: string; version: number }[] = [];

async function seed(): Promise<void> {
  const ctx = await owner();
  try {
    const cat = await api(ctx, '/categories', {
      status: 'published',
      translations: {
        az: { name: 'E2E Yığım', slug: 'e2e-yigim' },
        en: { name: 'E2E Build', slug: 'e2e-build' },
      },
    });
    const up = await ctx.post(`${ADMIN}/api/v1/admin/media`, {
      multipart: {
        file: {
          name: 'yigim.png',
          mimeType: 'image/png',
          buffer: solidPng(600, 750, [110, 90, 70]),
        },
        altAz: 'E2E yığım',
      },
    });
    const media = ((await up.json()) as { id: string }).id;

    let size = await api(ctx, '/attributes', {
      code: 'e2e_bb_olcu',
      type: 'single_select',
      isVariantAxis: true,
      translations: { az: { name: 'Ölçü' }, en: { name: 'Size' } },
    });
    for (const code of ['bbm', 'bbl']) {
      size = await api(
        ctx,
        `/attributes/${size.id}/options`,
        { code, translations: { az: { label: code.slice(2) }, en: { label: code.slice(2) } } },
        size.version,
      );
    }

    const brand = async (name: string, slug: string) =>
      (await api(ctx, '/brands', { name, slug })).id;
    const brands = [
      await brand('E2E Alfa BB', 'e2e-bb-alfa'),
      await brand('E2E Beta BB', 'e2e-bb-beta'),
    ];

    const product = async (slug: string, name: string, price: number, axes: (string | null)[]) => {
      let p = await api(ctx, '/products', {
        translations: {
          az: { name, slug },
          en: { name: `${name} EN`, slug: `${slug}-en` },
        },
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: [media],
        boxEligible: true,
        ...(slug === 'e2e-bb-sabun' ? { brandId: brands[0] } : {}),
        ...(slug === 'e2e-bb-cay' ? { brandId: brands[1] } : {}),
      });
      for (const [i, axis] of axes.entries()) {
        const option = size.options.find((o) => o.code === axis)?.id;
        p = await api(
          ctx,
          `/products/${p.id}/variants`,
          {
            sku: `${slug}-${i}`.toUpperCase(),
            priceMinor: price,
            ...(option ? { axisValues: { [size.id]: option } } : {}),
          },
          p.version,
        );
        const item = p.variants[p.variants.length - 1]?.inventory?.itemId;
        if (item) await api(ctx, `/inventory/${item}/adjustments`, { delta: 20, reason: 'E2E' });
      }
      const live = await api(ctx, `/products/${p.id}/publish`, {}, p.version);
      cleanup.push({ path: `/products/${p.id}/unpublish`, version: live.version });
    };
    await product('e2e-bb-sabun', 'E2E Sabun', 1000, [null]);
    await product('e2e-bb-cay', 'E2E Çay', 1200, [null]);
    await product('e2e-bb-koynek', 'E2E Köynək', 3000, ['bbm', 'bbl']);

    for (const [sku, name, slots, price] of [
      ['BB-BIG', 'E2E Böyük qutu', 3, 500],
      ['BB-SMALL', 'E2E Kiçik qutu', 1, 300],
    ] as const) {
      const pack = await api(ctx, '/packaging', {
        sku,
        capacitySlots: slots,
        priceMinor: price,
        status: 'active',
        builderVisible: true,
        primaryMediaId: media,
        mediaIds: [media],
        translations: { az: { name }, en: { name: `${name} EN` } },
      });
      await api(ctx, `/inventory/${pack.stock.itemId}/adjustments`, { delta: 50, reason: 'E2E' });
      if (sku === 'BB-SMALL') smallStock = pack.stock.itemId;
      else bigStock = pack.stock.itemId;
      cleanup.push({ path: `/packaging/${pack.id}`, status: 'draft', version: pack.version });
    }
  } finally {
    await ctx.dispose();
  }
}

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ baseURL: E2E_APP_ORIGIN });

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed();
});

test.afterAll(async () => {
  const ctx = await owner();
  for (const c of cleanup) {
    const headers = { 'idempotency-key': randomUUID(), 'if-match': `"${c.version}"` };
    const url = `${ADMIN}/api/v1/admin${c.path}`;
    await (c.status
      ? ctx.patch(url, { headers, data: { status: c.status } })
      : ctx.post(url, { headers, data: {} }));
  }
  await ctx.dispose();
});

const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });

/** Overflow at every width, axe at phone and desktop, optional screenshots. */
async function audit(page: Page, name: string): Promise<void> {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page), `${name} overflow at ${width}`).toBeLessThanOrEqual(0);
    if (width === 375 || width === 1440) await expectNoAxeViolations(page);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      // A tall viewport instead of fullPage: Chrome's full-page stitching repeats tiles here.
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: `${SHOTS}/builder-${name}-${width}.png` });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

/** Viewport screenshots of an open dialog at each width. */
async function shoot(page: Page, name: string, widths = WIDTHS): Promise<void> {
  if (!SHOTS) return;
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    expect(await overflow(page), `${name} overflow at ${width}`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/builder-${name}-${width}.png` });
  }
}

const next = (page: Page, label = 'Davam et') =>
  page.getByRole('button', { name: label, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name });

test('az: full flow with capacity error, message, review and reload', async ({ page }) => {
  test.setTimeout(120_000);
  await ownClientIp(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/oz-qutunu-yarat');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Öz qutunuzu yaradın');
  await expect(next(page)).toHaveAttribute('aria-disabled', 'true');

  await page.getByRole('radio', { name: /E2E Böyük qutu/ }).check();
  await audit(page, 'step1');
  await next(page).press('Enter');
  await expect(heading(page, 'Məhsulları əlavə edin')).toBeFocused();

  await page.getByRole('tab', { name: 'E2E Yığım' }).click();
  await page.getByRole('button', { name: 'Qutuya əlavə et: E2E Sabun' }).press('Enter');
  await page.getByRole('button', { name: 'Qutuya əlavə et: E2E Çay' }).press('Enter');
  await page.getByRole('button', { name: 'Qutuya əlavə et: E2E Köynək' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'E2E Köynək' });
  await expect(dialog.getByRole('radio').first()).toBeVisible();
  await expectNoAxeViolations(page);
  await shoot(page, 'dialog');
  await page.setViewportSize({ width: 1440, height: 900 });
  await dialog.getByRole('button', { name: 'Qutuya əlavə et' }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('meter')).toHaveAttribute('aria-valuenow', '3');
  await expect(page.getByRole('complementary').getByText('57,00 ₼')).toBeVisible();
  await audit(page, 'step2-full');

  // A smaller box keeps the items and explains the problem in text.
  await page.getByRole('button', { name: /Qutu$/ }).first().click();
  await page.getByRole('radio', { name: /E2E Kiçik qutu/ }).check();
  await next(page).click();
  await expect(page.getByText(/Qutuya 3 yer lazımdır, tutum 1\./)).toBeVisible();
  await next(page).click();
  const alert = page.getByRole('alert').filter({ hasText: 'Davam etmək üçün düzəldin' });
  await expect(alert).toBeFocused();
  await audit(page, 'step2-over');

  await page.getByRole('button', { name: 'Qutunu dəyiş' }).click();
  await page.getByRole('radio', { name: /E2E Böyük qutu/ }).check();
  await next(page).click();
  await next(page).click();
  await expect(heading(page, 'Hədiyyə mesajı')).toBeFocused();

  const message = page.getByLabel('Hədiyyə mesajı (könüllü)');
  await message.fill('a'.repeat(201));
  await expect(page.getByText('1 simvol artıqdır')).toBeVisible();
  await message.fill('Ad günün mübarək, əziz dost!');
  await audit(page, 'step3');
  await next(page).click();
  await expect(heading(page, 'Yoxlama')).toBeFocused();

  const add = page.getByRole('button', { name: 'Səbətə əlavə et' });
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  await add.press('Enter');
  await expect(page.getByText(/Səbət tezliklə açılacaq/)).toBeFocused();
  await expect(page.getByRole('complementary').getByText('57,00 ₼')).toBeVisible();
  await audit(page, 'step4');

  await page.reload();
  await expect(heading(page, 'Yoxlama')).toBeVisible();
  await expect(page.getByText('“Ad günün mübarək, əziz dost!”')).toBeVisible();

  await expect(page.getByRole('complementary').getByText('57,00 ₼')).toBeVisible();

  // Phone: the summary opens as a sheet and Esc returns focus to its button.
  await page.setViewportSize({ width: 375, height: 800 });
  const show = page.getByRole('button', { name: 'Qutunu göstər' });
  await show.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Qutunuz' })).toBeVisible();
  await expectNoAxeViolations(page);
  await shoot(page, 'sheet', WIDTHS.slice(0, 4));
  for (const width of WIDTHS.slice(0, 4)) {
    await page.setViewportSize({ width, height: 800 });
    await page.getByRole('button', { name: 'Bağla' }).click({ trial: true });
  }
  await page.setViewportSize({ width: 375, height: 800 });
  await page.keyboard.press('Escape');
  await expect(show).toBeFocused();
});

test('en: smoke on the English route', async ({ page }) => {
  await ownClientIp(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/en/build-your-box');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Build your own box');
  await page.getByRole('radio', { name: /E2E Böyük qutu EN/ }).check();
  await next(page, 'Continue').click();
  await page.getByRole('button', { name: 'Add to box: E2E Sabun EN' }).click();
  await expect(page.getByText('1 / 3 slots').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('₼15.00').filter({ visible: true }).first()).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await expectNoAxeViolations(page);
});

/** A box with one product, on step 2. */
async function startBox(page: Page): Promise<void> {
  await ownClientIp(page);
  await page.goto('/oz-qutunu-yarat');
  await page.getByRole('radio', { name: /E2E Böyük qutu/ }).check();
  await next(page).click();
  await page.getByRole('button', { name: 'Qutuya əlavə et: E2E Sabun' }).click();
  await expect(page.getByRole('meter')).toHaveAttribute('aria-valuenow', '1');
}

test('restore, brand filter, back/forward and invalid storage', async ({ page }) => {
  await startBox(page);
  await page.getByRole('checkbox', { name: /E2E Alfa BB/ }).check();
  await expect(page).toHaveURL(/step=2&brand=e2e-bb-alfa/);
  await expect(page.getByRole('button', { name: /əlavə et: E2E Çay/ })).toBeHidden();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /E2E Alfa BB/ })).toBeChecked();
  await expect(page.getByRole('meter')).toHaveAttribute('aria-valuenow', '1');
  await page.goBack();
  await expect(heading(page, 'Qutunu seçin')).toBeVisible();
  await page.goForward();
  await expect(heading(page, 'Məhsulları əlavə edin')).toBeVisible();

  await page.evaluate(() => sessionStorage.setItem('mg.box-builder.v1', '{broken'));
  await page.goto('/oz-qutunu-yarat?step=4');
  await expect(heading(page, 'Qutunu seçin')).toBeVisible();
});

test('network failure on validate blocks Next, keeps the draft and recovers', async ({ page }) => {
  await startBox(page);
  await page.route('**/box-builder/validate', (r) => r.abort());
  await page.getByRole('button', { name: 'Qutuya əlavə et: E2E Çay' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'yoxlanmadı' })).toBeVisible();
  await expect(next(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('meter')).toHaveAttribute('aria-valuenow', '2');
  await expectNoAxeViolations(page);
  await page.unroute('**/box-builder/validate');
  await page.getByRole('button', { name: 'Yenidən cəhd et' }).click();
  await expect(next(page)).toHaveAttribute('aria-disabled', 'false');
  await expect(page.getByRole('complementary').getByText('27,00 ₼')).toBeVisible();
});

test('keyboard only: packaging to review, and focus is never under the phone bar', async ({
  page,
}) => {
  await ownClientIp(page);
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto('/oz-qutunu-yarat');
  await expect(page.getByRole('radio').first()).toBeVisible();
  const covered: string[] = [];
  const tabTo = async (label: RegExp) => {
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      const f = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        const name =
          el.getAttribute('aria-label') ??
          (el as HTMLInputElement).labels?.[0]?.textContent ??
          el.textContent ??
          '';
        return { name, ok: !hit || el.contains(hit) || !!hit.closest('label')?.contains(el) };
      });
      if (!f.ok) covered.push(f.name);
      if (label.test(f.name)) return;
    }
    throw new Error(`not reachable by Tab: ${label}`);
  };
  await tabTo(/E2E (Böyük|Kiçik) qutu/);
  await page.keyboard.press('Space');
  if (!(await page.getByRole('radio', { name: /E2E Böyük qutu/ }).isChecked())) {
    await page.keyboard.press('ArrowRight');
  }
  await expect(page.getByRole('radio', { name: /E2E Böyük qutu/ })).toBeChecked();
  await tabTo(/^Davam et$/);
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Məhsulları əlavə edin')).toBeFocused();
  await expect(page.getByRole('tab', { name: 'E2E Yığım' })).toBeVisible();
  await tabTo(/^Hamısı$/);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { selected: true })).not.toHaveText('Hamısı');
  await expect(page.getByRole('tab', { selected: true })).toBeFocused();
  await tabTo(/əlavə et: E2E Sabun/);
  await page.keyboard.press('Enter');
  await tabTo(/^Davam et$/);
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Hədiyyə mesajı')).toBeFocused();
  await tabTo(/^Davam et$/);
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Yoxlama')).toBeFocused();
  await tabTo(/Səbətə əlavə et/);
  expect(covered, 'focused controls under the sticky bar').toEqual([]);
});

test('offline keeps the price; a rejected box is cleared with a reason', async ({ page }) => {
  await startBox(page);
  const total = page.getByRole('complementary').getByText('15,00 ₼');
  await expect(total).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.getByText(/Bağlantı yoxdur/)).toBeVisible();
  await expect(total).toBeVisible();
  await page.route('**/box-builder/validate', (r) =>
    r.fulfill({
      json: {
        valid: false,
        priceMinor: { packaging: 0, items: 1000, total: 1000 },
        errors: [{ path: '/packagingId', code: 'packaging-inactive' }],
      },
    }),
  );
  await page.context().setOffline(false);
  await expect(heading(page, 'Qutunu seçin')).toBeFocused();
  await expect(page.getByText('Bu qutu artıq satılmır. Başqa qutu seçin.')).toBeVisible();
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
});

test('unavailable item and box are explained', async ({ page }) => {
  await startBox(page);
  // Take the seeded Sabun off sale and empty the small box.
  const ctx = await owner();
  const sabun = cleanup[0]!;
  const res = await ctx.post(`${ADMIN}/api/v1/admin${sabun.path}`, {
    data: {},
    headers: { 'idempotency-key': randomUUID(), 'if-match': `"${sabun.version}"` },
  });
  expect(res.ok()).toBe(true);
  await api(ctx, `/inventory/${smallStock}/adjustments`, { delta: -50, reason: 'E2E' });
  await ctx.dispose();

  await page.reload();
  await expect(page.getByText('Bu məhsul artıq satışda deyil.').first()).toBeVisible();
  await next(page).click();
  await expect(page.getByRole('alert').filter({ hasText: 'düzəldin' })).toBeFocused();
  await expectNoAxeViolations(page);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/extra-item-320.png`, fullPage: true });
  await page.getByRole('button', { name: 'Sil: E2E Sabun' }).click();
  await expect(heading(page, 'Məhsulları əlavə edin')).toBeFocused();
  // The bar price follows the latest validation: the box alone, 5,00.
  await expect(page.getByText('5,00 ₼', { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByRole('button', { name: 'Geri' }).click();
  await expect(page.getByRole('radio', { name: /E2E Kiçik qutu/ })).toBeDisabled();
  // Other specs' packaging may also be out of stock, so look only at this box's tile.
  await expect(
    page.locator('label').filter({ hasText: 'E2E Kiçik qutu' }).getByText('Stokda yoxdur'),
  ).toBeVisible();
  await expectNoAxeViolations(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/extra-box-320.png`, fullPage: true });
});

test('offline keeps the last price', async ({ page, context }) => {
  // The Sabun is off sale by now, so this draft uses the Çay (5,00 box + 12,00).
  await ownClientIp(page);
  await page.goto('/oz-qutunu-yarat');
  await page.getByRole('radio', { name: /E2E Böyük qutu/ }).check();
  await next(page).click();
  await page.getByRole('button', { name: 'Qutuya əlavə et: E2E Çay' }).click();
  const total = page.getByRole('complementary').getByText('17,00 ₼');
  await expect(total).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText(/Bağlantı yoxdur/)).toBeVisible();
  await expect(total).toBeVisible();
  await context.setOffline(false);
});

test('a box the server rejects is cleared and explained on step 1', async ({ page }) => {
  await ownClientIp(page);
  await page.goto('/oz-qutunu-yarat');
  await page.getByRole('radio', { name: /E2E Böyük qutu/ }).check();
  await next(page).click();
  await page.getByRole('button', { name: 'Qutuya əlavə et: E2E Çay' }).click();
  await expect(page.getByRole('complementary').getByText('17,00 ₼')).toBeVisible();
  const ctx = await owner();
  await api(ctx, `/inventory/${bigStock}/adjustments`, { delta: -50, reason: 'E2E' });
  await ctx.dispose();
  await page.reload();
  await expect(heading(page, 'Qutunu seçin')).toBeVisible();
  await expect(page.getByText('Bu qutu stokda qalmayıb. Başqa qutu seçin.')).toBeVisible();
  await expect(page.getByRole('radio', { name: /E2E Böyük qutu/ })).not.toBeChecked();
  await expectNoAxeViolations(page);
});

test('phone: the fixed bar does not hide the end of the footer', async ({ page }) => {
  await ownClientIp(page);
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto('/oz-qutunu-yarat');
  await expect(page.getByRole('radio').first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const hidden = await page
    .getByRole('contentinfo')
    .getByText(/©/)
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !el.contains(hit);
    });
  expect(hidden, 'copyright row covered at the end of the page').toBe(false);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/footer-375.png` });
});
