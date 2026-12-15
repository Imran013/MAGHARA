import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN, OWNER_STATE, expectNoAxeViolations } from './helpers';
import { solidPng } from './helpers/png';

// MG-129 (F13): admin products against the real admin API, 320-1440. Flow: create product -> add
// variant -> upload image -> incomplete publish checklist -> publish -> adjust stock, then the 412
// banner and `?deleted=1`. Set ADMIN_SHOTS_DIR to save a screenshot of every state (LES-025).
const SHOTS = process.env.ADMIN_SHOTS_DIR;
const WIDTHS = [320, 375, 768, 1024, 1440];
const ASSERT_WIDTHS = new Set([320, 768, 1024]);

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/products-${name}-${width}.png`, fullPage: true });
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });
}

/** Focus a control and activate it with the keyboard only. */
async function press(page: Page, target: Locator, key = 'Enter'): Promise<void> {
  await target.focus();
  await page.keyboard.press(key);
}

async function check(page: Page, width: number): Promise<void> {
  if (!ASSERT_WIDTHS.has(width)) return;
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await expectNoAxeViolations(page);
}

async function createCategory(page: Page, name: string): Promise<void> {
  await page.goto(`${ADMIN}/admin/kateqoriyalar`);
  await page.getByRole('link', { name: 'Yeni kateqoriya' }).first().click();
  const form = page.locator('#category-form');
  await form.locator('#cat-az-name').fill(name);
  await form.getByRole('button', { name: 'Yadda saxla' }).click();
  await expect(page.getByText('Kateqoriya yaradıldı.')).toBeVisible();
}

async function createProduct(page: Page, name: string, category?: string): Promise<void> {
  await page.goto(`${ADMIN}/admin/mehsullar/yeni`);
  await expect(page.getByRole('heading', { level: 1, name: 'Yeni məhsul' })).toBeVisible();
  const form = page.locator('form');
  await form.locator('#prod-az-name').fill(name);
  if (category) await form.getByLabel('Əsas kateqoriya').selectOption({ label: category });
  await form.getByRole('button', { name: 'Yadda saxla' }).click();
  await expect(page).toHaveURL(/\/admin\/mehsullar\/[0-9a-f-]{36}(\?created=1)?$/);
  await expect(page.locator('#prod-save')).toBeVisible();
}

for (const width of WIDTHS) {
  test.describe(`admin products at ${width}px`, () => {
    test.use({ storageState: OWNER_STATE, viewport: { width, height: 800 } });

    test('create, variant, image, checklist, publish, stock', async ({ page }) => {
      const cat = `E2E Kat ${width}`;
      const name = `E2E Məhsul Şəkər ${width}`;
      const sku = `E2E-${width}-A`;
      await createCategory(page, cat);

      await page.goto(`${ADMIN}/admin/mehsullar`);
      await expect(page.getByRole('heading', { level: 1, name: 'Məhsullar' })).toBeVisible();
      await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
      await shot(page, 'list-initial', width);
      await check(page, width);

      await page.goto(`${ADMIN}/admin/mehsullar/yeni`);
      await expect(page.locator('#prod-az-name')).toBeVisible();
      await page.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByRole('alert').first()).toContainText('xəta');
      await shot(page, 'create-errors', width);
      await check(page, width);

      await createProduct(page, name, cat);
      await expect(page.getByText('Məhsul qaralama kimi yaradıldı.')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
      await shot(page, 'editor-created', width);
      await check(page, width);

      // Publish an incomplete product: the dialog lists what is missing.
      await press(page, page.locator('#life-publish'));
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await shot(page, 'publish-dialog', width);
      await dialog.getByRole('button', { name: 'Dərc et' }).click();
      await expect(dialog.getByText('Dərc üçün çatışmayanlar:')).toBeVisible();
      await expect(dialog.getByText('Ən azı bir aktiv variant lazımdır.')).toBeVisible();
      await expect(dialog.getByText(/Ən azı bir şəkil/).last()).toBeVisible();
      await shot(page, 'publish-checklist-dialog', width);
      await check(page, width);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();

      // Upload an image and save it onto the product.
      await page
        .locator('input[type="file"]')
        .setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: solidPng() });
      const upload = page.getByRole('dialog');
      await expect(upload).toBeVisible();
      await shot(page, 'upload-dialog-open', width);
      await upload.getByRole('button', { name: 'Yüklə' }).click();
      await expect(upload.getByText('Alt mətn vacibdir.')).toBeVisible();
      await shot(page, 'upload-dialog-error', width);
      await upload.getByLabel('Alt mətn (Azərbaycanca)').fill('Şəkər qabı masanın üstündə');
      await shot(page, 'upload-dialog', width);
      await check(page, width);
      await upload.getByRole('button', { name: 'Yüklə' }).click();
      await expect(upload).toBeHidden();
      await page.locator('#prod-save').click();
      await expect(page.getByText('Dəyişikliklər saxlanıldı.')).toBeVisible();
      await page.locator('#sec-media').scrollIntoViewIfNeeded();
      // The gallery thumbnail really loads from the media route (not a broken image).
      const thumb = page.getByRole('list', { name: 'Məhsul şəkilləri' }).locator('img').first();
      await expect(thumb).toBeVisible();
      await expect
        .poll(() => thumb.evaluate((el: HTMLImageElement) => el.naturalWidth))
        .toBeGreaterThan(0);
      await shot(page, 'media', width);
      await check(page, width);

      // Variant dialog, keyboard only.
      await press(page, page.getByRole('button', { name: 'Variant əlavə et' }));
      const variant = page.getByRole('dialog');
      await expect(variant).toBeVisible();
      await shot(page, 'variant-dialog-open', width);
      await variant.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(variant.getByRole('alert').first()).toBeVisible();
      await shot(page, 'variant-dialog-errors', width);
      await variant.getByLabel('SKU').fill(sku);
      await variant.getByLabel('Qiymət (AZN)', { exact: true }).fill('12.50');
      await shot(page, 'variant-dialog', width);
      await check(page, width);
      await variant.getByLabel('Qiymət (AZN)', { exact: true }).press('Enter');
      await expect(variant).toBeHidden();
      await expect(page.getByRole('row', { name: new RegExp(sku) })).toBeVisible();
      await shot(page, 'variants', width);

      // Publish.
      await press(page, page.locator('#life-publish'));
      await page.getByRole('dialog').getByRole('button', { name: 'Dərc et' }).click();
      await expect(page.getByText('Məhsul dərc olundu.')).toBeVisible();
      await expect(page.getByRole('dialog')).toBeHidden();
      await shot(page, 'editor-published', width);
      await check(page, width);

      // Stock: the new standard variant starts at 0; adjust it with the keyboard.
      await page.goto(`${ADMIN}/admin/stok`);
      await expect(page.getByRole('heading', { level: 1, name: 'Stok' })).toBeVisible();
      await page.getByLabel('SKU və ya məhsul axtar').fill(sku);
      const stockRow = page.getByRole('row', { name: new RegExp(sku) });
      await expect(stockRow).toBeVisible();
      await shot(page, 'stock-list', width);
      await check(page, width);
      await press(page, page.getByRole('button', { name: `Stoku düzəlt: ${sku}` }));
      const adjust = page.getByRole('dialog');
      await adjust.locator('#adjust-delta').fill('20');
      await adjust.locator('#adjust-reason').fill('Yeni partiya qəbul edildi');
      await expect(adjust.getByText(/Yeni qalıq: 20/)).toBeVisible();
      await shot(page, 'stock-adjust', width);
      await check(page, width);
      await adjust.getByRole('button', { name: 'Düzəlt' }).click();
      await expect(adjust).toBeHidden();
      await expect(stockRow).toContainText('20');
      await press(page, page.getByRole('button', { name: `Hərəkətlər: ${sku}` }));
      await expect(page.getByRole('dialog')).toContainText('Yeni partiya qəbul edildi');
      await shot(page, 'stock-movements', width);
      await check(page, width);
    });

    test('412 banner, delete note and list filters', async ({ page }) => {
      const name = `E2E Silinən ${width}`;
      await createProduct(page, name);
      await shot(page, 'editor-draft-no-category', width);

      // 412 on save: banner shown and the owner's text kept.
      await page.route('**/api/v1/admin/products/*', (route) =>
        route.request().method() === 'PATCH'
          ? route.fulfill({
              status: 412,
              contentType: 'application/problem+json',
              body: JSON.stringify({
                type: 'https://x/problems/version-mismatch',
                title: 'Version mismatch',
                status: 412,
              }),
            })
          : route.continue(),
      );
      await page.locator('#prod-az-name').fill(`${name} yeni`);
      await page.locator('#prod-save').click();
      const banner = page
        .getByRole('alert')
        .filter({ hasText: 'Bu məhsul başqa istifadəçi tərəfindən dəyişdirilib' });
      await expect(banner).toBeVisible();
      await expect(page.locator('#prod-az-name')).toHaveValue(`${name} yeni`);
      await shot(page, 'conflict-banner', width);
      await check(page, width);
      await page.unroute('**/api/v1/admin/products/*');

      // Delete the draft: the unsaved edit asks first, then the confirm; back on the list with the note.
      await page.locator('#life-delete').click();
      await page.getByRole('button', { name: 'Dəyişiklik olmadan davam et' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Sil' }).click();
      await expect(page.getByText('Məhsul silindi.').first()).toBeVisible();
      await expect(page).toHaveURL(`${ADMIN}/admin/mehsullar`);
      await shot(page, 'list-after-delete', width);

      await page.goto(`${ADMIN}/admin/mehsullar?status=published`);
      await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
      await shot(page, 'list-published', width);
      await check(page, width);
      await page.goto(`${ADMIN}/admin/mehsullar?q=zzzz-yoxdur`);
      await expect(page.getByText('Heç nə tapılmadı.')).toBeVisible();
      await shot(page, 'list-empty-filter', width);
      await check(page, width);
    });
  });
}
