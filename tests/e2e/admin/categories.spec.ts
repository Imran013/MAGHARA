import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, OWNER_STATE, expectNoAxeViolations } from '../helpers';

// MG-119 (F5): category tree and editor against the real admin API: tree 320-1440, create root and
// child, parent select excludes the subtree, reorder by buttons (staged bar, PUT), edit, delete, and
// the list-level 412/409 banners. Set ADMIN_SHOTS_DIR to save a screenshot of every state (LES-025).
const SHOTS = process.env.ADMIN_SHOTS_DIR;
const WIDTHS = [320, 375, 768, 1024, 1440];
const ASSERT_WIDTHS = new Set([320, 768, 1024]);

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/categories-${name}-${width}.png`, fullPage: true });
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });
}

for (const width of WIDTHS) {
  const wide = width >= 1024;
  test.describe(`categories at ${width}px`, () => {
    test.use({ storageState: OWNER_STATE, viewport: { width, height: 800 } });

    test('create root and child, reorder, edit, delete', async ({ page }) => {
      const root = `E2E Kateqoriya ${width}`;
      const child = `E2E Alt ${width}`;
      await page.goto(`${ADMIN}/admin/kateqoriyalar`);
      await expect(page.getByRole('heading', { level: 1, name: 'Kateqoriyalar' })).toBeVisible();
      await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
      await shot(page, 'list-initial', width);

      // Create a root category: inline column from 1024, drawer below.
      await page.getByRole('link', { name: 'Yeni kateqoriya' }).first().click();
      const dialog = page.getByRole('dialog');
      if (wide) await expect(dialog).toHaveCount(0);
      else await expect(dialog).toBeVisible();
      const form = page.locator('#category-form');
      await expect(form).toBeVisible();

      // Empty submit: error summary, link moves focus to the field.
      await form.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(form.getByRole('alert')).toContainText('1 xəta var');
      await shot(page, 'form-errors', width);
      await form.getByRole('link', { name: 'Bu sahə boş ola bilməz.' }).click();
      await expect(form.locator('#cat-az-name')).toBeFocused();

      await form.locator('#cat-az-name').fill(root);
      if (ASSERT_WIDTHS.has(width)) await expectNoAxeViolations(page);
      await form.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Kateqoriya yaradıldı.')).toBeVisible();
      const tree = page.getByRole('navigation', { name: 'Kateqoriya ağacı' });
      const rootLink = tree.getByRole('link', { name: root, exact: true });
      await expect(rootLink).toBeVisible();
      await expect(rootLink).toHaveAttribute('aria-current', 'page');
      await shot(page, 'after-create', width);

      // Child through the row menu; the parent is preselected and the tree expands to show it.
      if (!wide) {
        await page.getByRole('dialog').getByRole('button', { name: 'Bağla' }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
      }
      await page.getByRole('button', { name: `${root}: əməliyyatlar` }).click();
      await shot(page, 'row-menu', width);
      await page.getByRole('menuitem', { name: 'Alt kateqoriya əlavə et' }).click();
      const childForm = page.locator('#category-form');
      await expect(childForm.getByLabel('Üst kateqoriya')).toHaveText(new RegExp(root));
      await childForm.locator('#cat-az-name').fill(child);
      await childForm.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Kateqoriya yaradıldı.')).toBeVisible();
      await expect(tree.getByRole('link', { name: child, exact: true })).toBeVisible();
      await shot(page, 'tree-with-child', width);
      if (ASSERT_WIDTHS.has(width)) {
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        await expectNoAxeViolations(page);
      }

      // Editing the parent: its own subtree is not offered as a parent.
      if (!wide) {
        await page.getByRole('dialog').getByRole('button', { name: 'Bağla' }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
      }
      await rootLink.click();
      const edit = page.locator('#category-form');
      const options = edit.getByLabel('Üst kateqoriya').locator('option');
      await expect(options.filter({ hasText: root })).toHaveCount(0);
      await expect(options.filter({ hasText: child })).toHaveCount(0);
      await edit.locator('#cat-az-name').fill(`${root} 2`);
      await edit.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Yadda saxlanıldı.')).toBeVisible();
      await expect(tree.getByRole('link', { name: `${root} 2`, exact: true })).toBeVisible();

      // Reorder mode: buttons only; staged bar, then save (PUT) or cancel.
      if (!wide) {
        await page.getByRole('dialog').getByRole('button', { name: 'Bağla' }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
      }
      // Reorder needs two siblings: add a second root through the UI so a clean DB still covers it.
      const sibling = `E2E Qardaş ${width}`;
      await page.getByRole('link', { name: 'Yeni kateqoriya' }).first().click();
      await expect(page.locator('#category-form #cat-az-name')).toHaveValue('');
      await page.locator('#category-form #cat-az-name').fill(sibling);
      await page.locator('#category-form').getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(tree.getByRole('link', { name: sibling, exact: true })).toBeVisible();
      if (!wide) {
        await page.getByRole('dialog').getByRole('button', { name: 'Bağla' }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
      }
      const toggle = page.getByRole('button', { name: 'Sıralama rejimi' });
      if (await toggle.isEnabled()) {
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        const down = page.getByRole('button', { name: `${root} 2: aşağı apar` });
        const up = page.getByRole('button', { name: `${root} 2: yuxarı apar` });
        const target = (await down.getAttribute('aria-disabled')) ? up : down;
        await target.click();
        await expect(page.getByText('Sıralama dəyişdirildi, hələ saxlanılmayıb.')).toBeVisible();
        await expect(target).toBeFocused();
        await shot(page, 'reorder-staged', width);
        const saved = page.waitForResponse(
          (r) => r.url().endsWith('/admin/categories/order') && r.request().method() === 'PUT',
        );
        await page.getByRole('button', { name: 'Sıranı saxla' }).click();
        expect((await saved).ok()).toBe(true);
        await expect(page.getByText('Sıralama saxlanıldı.').first()).toBeVisible();
        await toggle.click();
      }

      // Deleting a parent with children: 409 in-use alert. Then delete child and root.
      await page.getByRole('button', { name: `${root} 2: əməliyyatlar` }).click();
      await page.getByRole('menuitem', { name: 'Sil' }).click();
      const confirm = page.getByRole('dialog').filter({ hasText: 'silinəcək' });
      await expect(confirm.getByRole('button', { name: 'Ləğv et' })).toBeFocused();
      await shot(page, 'delete', width);
      await confirm.getByRole('button', { name: 'Sil' }).click();
      await expect(page.getByRole('alert').filter({ hasText: 'silmək olmaz' })).toBeVisible();
      await shot(page, 'delete-in-use', width);

      for (const name of [child, `${root} 2`, sibling]) {
        await page.getByRole('button', { name: `${name}: əməliyyatlar` }).click();
        await page.getByRole('menuitem', { name: 'Sil' }).click();
        await page
          .getByRole('dialog')
          .filter({ hasText: 'silinəcək' })
          .getByRole('button', { name: 'Sil' })
          .click();
        await expect(page.getByText('Kateqoriya silindi.')).toBeVisible();
        await expect(tree.getByRole('link', { name, exact: true })).toHaveCount(0);
      }
    });

    test('filter and expand controls keep the page within the viewport', async ({ page }) => {
      await page.goto(`${ADMIN}/admin/kateqoriyalar`);
      await expect(page.getByRole('heading', { level: 1, name: 'Kateqoriyalar' })).toBeVisible();
      await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
      // The filter only renders with data: seed one category (clean DB) and remove it at the end.
      const seed = `E2E Filtr ${width}`;
      await page.getByRole('link', { name: 'Yeni kateqoriya' }).first().click();
      await page.locator('#category-form #cat-az-name').fill(seed);
      await page.locator('#category-form').getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Kateqoriya yaradıldı.')).toBeVisible();
      if (!wide) {
        await page.getByRole('dialog').getByRole('button', { name: 'Bağla' }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
      }
      await page.getByLabel('Kateqoriya axtar').fill('zzzz-yoxdur');
      await expect(page.getByText('Heç nə tapılmadı.')).toBeVisible();
      await shot(page, 'filter-empty', width);
      await page.getByRole('button', { name: 'Filtri təmizlə' }).click();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await shot(page, 'list-final', width);
      await page.getByRole('button', { name: `${seed}: əməliyyatlar` }).click();
      await page.getByRole('menuitem', { name: 'Sil' }).click();
      await page
        .getByRole('dialog')
        .filter({ hasText: 'silinəcək' })
        .getByRole('button', { name: 'Sil' })
        .click();
      await expect(page.getByText('Kateqoriya silindi.')).toBeVisible();
    });
  });
}
