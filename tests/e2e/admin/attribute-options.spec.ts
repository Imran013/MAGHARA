import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, OWNER_STATE, expectNoAxeViolations } from '../helpers';

// MG-118 (F4): attribute options against the real admin API: create a select attribute (focus goes
// to "Seçim əlavə et"), add with code prefill, edit twice in a row (version threading), reorder with
// buttons, delete, then clean up. Set ADMIN_SHOTS_DIR to save a screenshot of every state (LES-025).
const SHOTS = process.env.ADMIN_SHOTS_DIR;
const WIDTHS = [320, 375, 768, 1024, 1440];
const ASSERT_WIDTHS = new Set([320, 768, 1024]);

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({
    path: `${SHOTS}/attribute-options-${name}-${width}.png`,
    fullPage: true,
  });
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });
}

for (const width of WIDTHS) {
  test.describe(`attribute options at ${width}px`, () => {
    test.use({ storageState: OWNER_STATE, viewport: { width, height: 800 } });

    test('create, add, edit twice, reorder, delete', async ({ page }) => {
      const code = `e2e_opt_${width}`;
      const name = `E2E Seçim ${width}`;
      await page.goto(`${ADMIN}/admin/atributlar`);
      await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
      await page.getByRole('link', { name: 'Yeni atribut' }).first().click();
      const editor = page.locator('#attribute-form');
      await expect(editor).toBeVisible();

      // New attribute: options need an id first.
      await expect(
        editor.getByText('Seçimləri əlavə etmək üçün əvvəlcə atributu saxlayın.'),
      ).toBeVisible();
      await shot(page, 'unsaved-note', width);
      await editor.getByLabel('Kod').fill(code);
      await editor.locator('#attr-az-name').fill(name);
      await editor.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Atribut yaradıldı.')).toBeVisible();

      // Saved select-type attribute: focus lands on "Seçim əlavə et"; empty state shown.
      const add = editor.getByRole('button', { name: 'Seçim əlavə et' });
      await expect(add).toBeFocused();
      await expect(editor.getByText('Hələ seçim yoxdur.')).toBeVisible();
      await shot(page, 'empty', width);

      // Add two options; the code is suggested from the label and can be edited.
      for (const label of ['Şirin', 'Acı']) {
        await add.click();
        const dialog = page.getByRole('dialog', { name: 'Yeni seçim' });
        await expect(dialog).toBeVisible();
        await dialog.locator('#option-az-name').fill(label);
        if (label === 'Şirin') {
          await expect(dialog.locator('#option-code')).toHaveValue('sirin');
          if (width === 320 || width === 1440) await shot(page, 'dialog-add', width);
        }
        await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
        await expect(dialog).toBeHidden();
        await expect(editor.getByText(label, { exact: true })).toBeVisible();
      }
      await shot(page, 'two-options', width);

      // Two consecutive edits must not hit 412 (the attribute version is threaded).
      for (const next of ['sirin-2', 'sirin-3']) {
        await editor.getByRole('button', { name: 'Redaktə et: Şirin' }).click();
        const dialog = page.getByRole('dialog', { name: 'Seçimi redaktə et' });
        await dialog.locator('#option-code').fill(next);
        await expect(dialog.getByText(/Kodu dəyişmək süzgəc/)).toBeVisible();
        await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
        await expect(dialog).toBeHidden();
        await expect(editor.getByText(next, { exact: true })).toBeVisible();
      }

      // Reorder by buttons: staged bar, other actions disabled, save.
      await editor.getByRole('button', { name: 'Şirin: aşağı apar' }).click();
      await expect(editor.getByText('Sıralama dəyişdirildi, hələ saxlanılmayıb.')).toBeVisible();
      await expect(editor.getByRole('button', { name: 'Seçim əlavə et' })).toBeDisabled();
      await expect(editor.getByRole('button', { name: 'Şirin: aşağı apar' })).toBeFocused();
      await shot(page, 'staged', width);
      await editor.getByRole('button', { name: 'Sıranı saxla' }).click();
      await expect(editor.getByText('Sıralama dəyişdirildi, hələ saxlanılmayıb.')).toBeHidden();
      const names = editor
        .getByRole('list', { name: 'Seçimlər' })
        .locator('li [class*="optionName"]');
      await expect(names).toHaveText(['Acı', 'Şirin']);
      if (ASSERT_WIDTHS.has(width)) {
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        await expectNoAxeViolations(page);
      }

      // Delete an option: confirmation defaults to the safe button.
      await editor.getByRole('button', { name: 'Sil: Acı' }).click();
      const confirm = page.getByRole('dialog', { name: 'Seçimi sil' });
      await expect(confirm.getByRole('button', { name: 'Ləğv et' })).toBeFocused();
      await shot(page, 'delete', width);
      await confirm.getByRole('button', { name: 'Sil' }).click();
      await expect(confirm).toBeHidden();
      await expect(editor.getByText('Acı', { exact: true })).toHaveCount(0);
      await expect(editor.getByRole('heading', { name: 'Seçimlər' })).toBeFocused();

      // Clean up: remove the attribute (its options go with it).
      await editor.getByRole('button', { name: 'Sil', exact: true }).click();
      await page
        .getByRole('dialog')
        .filter({ hasText: 'silinəcək' })
        .getByRole('button', { name: 'Sil' })
        .click();
      await expect(page.getByText('Atribut silindi.')).toBeVisible();
    });
  });
}
