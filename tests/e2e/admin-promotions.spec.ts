import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, OWNER_STATE, SUPPORT_STATE, expectNoAxeViolations } from './helpers';

// MG-211: admin promotions against the real API. Set ADMIN_SHOTS_DIR to save screenshots of every
// state at five widths (LES-025).
const SHOTS = process.env['ADMIN_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1440];
const SUFFIX = Date.now();
const NAME = `Yay endirimi ${SUFFIX}`;
const NAME_PRODUCTS = `Mehsul endirimi ${SUFFIX}`;
const CODE = `E2E${String(SUFFIX).slice(-8)}`;

async function noOverflow(page: Page, name: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const el = document.documentElement;
    const boxes = [el, ...document.querySelectorAll('main [role="region"], dialog[open]')];
    return Math.max(...boxes.map((box) => box.scrollWidth - box.clientWidth));
  });
  expect(overflow, `${name} overflow`).toBeLessThanOrEqual(0);
}

async function noUnderlines(page: Page, name: string): Promise<void> {
  const underlined = await page.evaluate(() =>
    [...document.querySelectorAll('main *')]
      .filter((el) => getComputedStyle(el).textDecorationLine.includes('underline'))
      .map((el) => el.tagName),
  );
  expect(underlined, `${name} underlined text`).toEqual([]);
}

/** Overflow, underline, axe and a screenshot at every width. */
async function audit(page: Page, name: string): Promise<void> {
  const before = page.viewportSize()!;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await noOverflow(page, `${name} ${width}`);
    await noUnderlines(page, `${name} ${width}`);
    if (width === 320 || width === 768 || width === 1440) await expectNoAxeViolations(page);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width, height: Math.max(height, 800) });
      await page.screenshot({ path: `${SHOTS}/promotions-${name}-${width}.png` });
    }
  }
  await page.setViewportSize(before);
}

const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const settled = (page: Page) =>
  expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);

test.describe.configure({ mode: 'serial', timeout: 180_000 });

test.describe('owner', () => {
  test.use({ storageState: OWNER_STATE, viewport: { width: 1280, height: 800 } });

  test('create, activate, coupon, usage report and archive', async ({ page }) => {
    await page.goto(`${ADMIN}/admin`);
    await page.getByRole('link', { name: 'Promosiyalar' }).first().click();
    await expect(h1(page)).toHaveText('Promosiyalar');
    await settled(page);
    await audit(page, 'list');

    await page.getByRole('link', { name: 'Yeni promosiya' }).click();
    await expect(h1(page)).toHaveText('Yeni promosiya');

    // Validation: empty name and value.
    await page.getByRole('button', { name: 'Promosiya yarat' }).click();
    await expect(page.getByText('Ad yazın.')).toBeVisible();
    await expect(page.getByLabel('Ad', { exact: true })).toBeFocused();
    await audit(page, 'create-errors');

    await page.getByLabel('Ad', { exact: true }).fill(NAME);
    await page.getByLabel(/Endirim dəyəri/).fill('10');
    await page.getByLabel(/Minimum sifariş məbləği/).fill('20');
    await page.getByLabel('Müştəri başına limit').fill('1');
    await audit(page, 'create-filled');
    await page.getByRole('button', { name: 'Promosiya yarat' }).click();

    await expect(h1(page)).toHaveText(NAME);
    await settled(page);
    await expect(page.getByText('Qaralama').first()).toBeVisible();
    await audit(page, 'detail-draft');

    // Activate: the restricted fields lock, name stays editable.
    await page.getByRole('button', { name: 'Aktivləşdir' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Promosiya aktivləşdirildi.' }),
    ).toBeFocused();
    await expect(page.getByLabel(/Endirim dəyəri/)).toBeDisabled();
    await expect(page.getByLabel('Ad', { exact: true })).toBeEnabled();
    await audit(page, 'detail-active');

    // Coupon: invalid code, then a valid one; shown upper-case with a copy button.
    await page.getByLabel('Kupon kodu').fill('a');
    await page.getByRole('button', { name: 'Kupon əlavə et' }).click();
    await expect(page.getByText(/Kod 3–40 simvol olmalı/)).toBeVisible();
    await page.getByLabel('Kupon kodu').fill(CODE.toLowerCase());
    await page.getByRole('button', { name: 'Kupon əlavə et' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: `${CODE} kuponu əlavə edildi.` }),
    ).toBeVisible();
    await expect(page.getByRole('rowheader', { name: CODE })).toBeVisible();
    await expect(page.getByRole('button', { name: `${CODE} kodunu kopyala` })).toBeVisible();
    await page.getByRole('button', { name: `${CODE} kodunu deaktiv et` }).click();
    await expect(
      page.getByRole('status').filter({ hasText: `${CODE} kuponu deaktiv edildi.` }),
    ).toBeVisible();
    await expect(page.getByText('Deaktiv', { exact: true }).first()).toBeVisible();

    // Usage report: no redemptions yet.
    await expect(page.getByRole('heading', { name: 'İstifadə hesabatı' })).toBeVisible();
    await expect(page.getByText('Bu promosiyadan hələ istifadə olunmayıb.')).toBeVisible();
    await audit(page, 'detail-coupons');

    // Archive with confirmation; Escape closes the dialog without archiving.
    await page.getByRole('button', { name: 'Arxivə göndər' }).click();
    const dialog = page.getByRole('dialog', { name: 'Promosiyanı arxivə göndər' });
    await expect(dialog).toBeVisible();
    await audit(page, 'archive-dialog');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Arxivə göndər' }).click();
    await dialog.getByRole('button', { name: 'Arxivə göndər' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Promosiya arxivə göndərildi.' }),
    ).toBeVisible();
    await expect(page.getByLabel('Ad', { exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Arxivə göndər' })).toHaveCount(0);
    await audit(page, 'detail-archived');

    // List: filter by status finds it.
    await page.getByRole('link', { name: 'Bütün promosiyalar' }).click();
    await page.getByLabel('Ada görə axtar').fill(NAME);
    await page.getByLabel('Status').selectOption('archived');
    await page.getByRole('button', { name: 'Tətbiq et' }).click();
    await expect(page.getByRole('link', { name: NAME })).toBeVisible();
    await expect(page).toHaveURL(/status=archived/);
    await audit(page, 'list-filtered');
  });

  test('product-scoped draft needs targets before activating', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/promosiyalar/yeni`);
    await page.getByLabel('Ad', { exact: true }).fill(NAME_PRODUCTS);
    await page.getByLabel('Nəyə tətbiq olunur').selectOption('product');
    await page.getByLabel(/Endirim dəyəri/).fill('5');
    await page.getByRole('button', { name: 'Promosiya yarat' }).click();
    await expect(h1(page)).toHaveText(NAME_PRODUCTS);
    await settled(page);
    await expect(page.getByRole('heading', { name: 'Hədəflər' })).toBeVisible();

    await page.getByRole('button', { name: 'Hədəfləri saxla' }).click();
    await expect(page.getByText('Ən azı bir məhsul və ya kateqoriya seçin.')).toBeVisible();
    await page.getByRole('button', { name: 'Aktivləşdir' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: /mümkün deyil|Aktivləşdirmək/ }),
    ).toBeVisible();
    await audit(page, 'targets-errors');
  });

  test('targets picker saves a product and a category and keeps them after reload', async ({
    page,
  }) => {
    const productName = `Hedef mehsul ${SUFFIX}`;
    const categoryName = `Hedef kateqoriya ${SUFFIX}`;

    await page.goto(`${ADMIN}/admin/kateqoriyalar`);
    await page.getByRole('link', { name: 'Yeni kateqoriya' }).first().click();
    await page.locator('#category-form #cat-az-name').fill(categoryName);
    await page.locator('#category-form').getByRole('button', { name: 'Yadda saxla' }).click();
    await expect(page.getByText('Kateqoriya yaradıldı.')).toBeVisible();

    await page.goto(`${ADMIN}/admin/mehsullar/yeni`);
    await page.locator('form #prod-az-name').fill(productName);
    await page.locator('form').getByRole('button', { name: 'Yadda saxla' }).click();
    await expect(page.locator('#prod-save')).toBeVisible();

    await page.goto(`${ADMIN}/admin/promosiyalar/yeni`);
    await page.getByLabel('Ad', { exact: true }).fill(`Hedef endirimi ${SUFFIX}`);
    await page.getByLabel('Nəyə tətbiq olunur').selectOption('product');
    await page.getByLabel(/Endirim dəyəri/).fill('7');
    await page.getByRole('button', { name: 'Promosiya yarat' }).click();
    await expect(h1(page)).toHaveText(`Hedef endirimi ${SUFFIX}`);
    await settled(page);

    const panel = page.getByRole('region', { name: 'Hədəflər' });
    await panel.getByLabel('Məhsul axtar').fill(productName);
    await panel.getByRole('button', { name: 'Axtar' }).click();
    await panel.getByRole('checkbox', { name: productName }).check();
    await panel.getByRole('checkbox', { name: categoryName }).check();
    await panel.getByRole('button', { name: 'Hədəfləri saxla' }).click();
    await expect(page.getByRole('status').filter({ hasText: /saxlanıldı|saxlandı/ })).toBeVisible();

    await page.reload();
    await settled(page);
    const again = page.getByRole('region', { name: 'Hədəflər' });
    await expect(again.getByRole('listitem').filter({ hasText: productName })).toBeVisible();
    await expect(again.getByRole('checkbox', { name: categoryName })).toBeChecked();
    await audit(page, 'targets-saved');
  });
});

test.describe('support (no promotions permission)', () => {
  test.use({ storageState: SUPPORT_STATE, viewport: { width: 1280, height: 800 } });

  test('is kept out of the promotions screens', async ({ page }) => {
    await page.goto(`${ADMIN}/admin`);
    await expect(page.getByRole('link', { name: 'Promosiyalar' })).toHaveCount(0);
    await page.goto(`${ADMIN}/admin/promosiyalar`);
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Promosiyalar');
  });
});
