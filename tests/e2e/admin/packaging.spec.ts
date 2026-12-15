import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, OWNER_STATE, SUPPORT_STATE, expectNoAxeViolations } from '../helpers';

// MG-155: packaging options admin screen against the real admin API. Set ADMIN_SHOTS_DIR to save
// screenshots of every state for visual review (LES-025).
const SHOTS = process.env.ADMIN_SHOTS_DIR;
const WIDTHS = [320, 375, 768, 1024, 1440];

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/packaging-${name}-${width}.png`, fullPage: true });
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });
}

test.describe('packaging without catalog.read', () => {
  test.use({ storageState: SUPPORT_STATE, viewport: { width: 1024, height: 800 } });

  test('shows 403 content on a direct URL', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/qablasdirma`);
    await expect(page.getByRole('heading', { level: 1, name: 'Giriş qadağandır' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

for (const width of WIDTHS) {
  test.describe(`packaging at ${width}px`, () => {
    test.use({ storageState: OWNER_STATE, viewport: { width, height: 800 } });

    test('create, edit, archive and delete', async ({ page }) => {
      const sku = `E2E-PKG-${width}`;
      const name = `E2E qutu ${width}`;
      await page.goto(`${ADMIN}/admin/qablasdirma`);
      await expect(page.getByRole('heading', { level: 1, name: 'Qablaşdırma' })).toBeVisible();
      await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
      await shot(page, 'list-initial', width);

      // Empty submit: error summary, then a link moves focus to the field.
      await page.getByRole('link', { name: 'Yeni qablaşdırma' }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(dialog.getByRole('alert')).toContainText('4 xəta var');
      await shot(page, 'dialog-error', width);
      await dialog.getByRole('link', { name: 'SKU boş ola bilməz.' }).click();
      await expect(dialog.getByLabel('SKU', { exact: true })).toBeFocused();
      await expectNoAxeViolations(page);

      await dialog.getByLabel('SKU', { exact: true }).fill(sku);
      await dialog.locator('#pkg-az-name').fill(name);
      await dialog.getByLabel('Tutum (yuva sayı)').fill('4');
      await dialog.getByLabel('Qiymət (AZN)').fill('12,50');
      await dialog.getByLabel('Status', { exact: true }).selectOption('active');
      await dialog.getByLabel('Konstruktorda göstər').check();
      await shot(page, 'dialog-filled', width);
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Qablaşdırma yaradıldı.')).toBeVisible();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
      await shot(page, 'list-filled', width);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      if (width >= 768) {
        const box = page.getByRole('region', { name: 'Qablaşdırma cədvəli' });
        expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      }
      await expectNoAxeViolations(page);

      // Same SKU again: server sku-taken lands on the field and input is kept.
      await page.getByRole('link', { name: 'Yeni qablaşdırma' }).first().click();
      await dialog.getByLabel('SKU', { exact: true }).fill(sku);
      await dialog.locator('#pkg-az-name').fill('Başqa');
      await dialog.getByLabel('Tutum (yuva sayı)').fill('2');
      await dialog.getByLabel('Qiymət (AZN)').fill('5');
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(dialog.getByText('Bu SKU artıq istifadə olunur.').first()).toBeVisible();
      await expect(dialog.getByLabel('SKU', { exact: true })).toHaveValue(sku);
      await shot(page, 'dialog-sku-taken', width);
      await page.keyboard.press('Escape');
      const unsaved = page.getByRole('dialog', { name: 'Yadda saxlanmamış dəyişikliklər var' });
      await expect(unsaved.getByRole('button', { name: 'Qal' })).toBeFocused();
      await unsaved.getByRole('button', { name: 'Ataraq çıx' }).click();
      await expect(dialog).toBeHidden();

      // Edit: the stock block links to the inventory screen.
      await page.getByRole('link', { name, exact: true }).click();
      await expect(dialog.locator('#pkg-az-name')).toHaveValue(name);
      await expect(
        dialog.getByRole('link', { name: 'Stoku stok ekranında düzəlt' }),
      ).toHaveAttribute('href', `/admin/stok?q=${sku}`);
      await shot(page, 'dialog-edit', width);
      await dialog.getByLabel('Qiymət (AZN)').fill('15');
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Yadda saxlanıldı.')).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: sku })).toContainText('15,00 AZN');

      // Archive from the row.
      const actions = page.getByRole('group', { name: `${name} üçün əməliyyatlar` });
      await actions.getByRole('button', { name: 'Arxivlə' }).click();
      await expect(page.getByText('Qablaşdırma arxivləndi.')).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: sku })).toContainText('Arxivlənib');
      await expect(actions.getByRole('button', { name: 'Arxivlə' })).toHaveCount(0);
      await shot(page, 'list-archived', width);

      // Filter by status.
      await page.getByLabel('Status', { exact: true }).selectOption('draft');
      await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
      await page.getByLabel('Status', { exact: true }).selectOption('archived');
      await expect(page.getByRole('link', { name, exact: true })).toBeVisible();

      // The inventory row for a packaging item links to packaging, never to /mehsullar/null.
      await page.goto(`${ADMIN}/admin/stok?q=${sku}`);
      const stockLink = page.locator('[data-stock-row]').first();
      await expect(stockLink).toHaveAttribute('href', `/admin/qablasdirma?q=${sku}`);
      await shot(page, 'inventory-link', width);
      await page.goto(`${ADMIN}/admin/qablasdirma`);

      // Delete: confirmation defaults to Ləğv et.
      await page
        .getByRole('group', { name: `${name} üçün əməliyyatlar` })
        .getByRole('button', { name: 'Sil' })
        .click();
      const confirm = page.getByRole('dialog').filter({ hasText: 'silinəcək' });
      await expect(confirm.getByRole('button', { name: 'Ləğv et' })).toBeFocused();
      await shot(page, 'dialog-delete', width);
      await confirm.getByRole('button', { name: 'Sil' }).click();
      await expect(page.getByText('Qablaşdırma silindi.')).toBeVisible();
      await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name: 'Qablaşdırma' })).toBeFocused();
    });
  });
}
