import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, OWNER_STATE, SUPPORT_STATE, expectNoAxeViolations } from '../helpers';

// MG-173: delivery configuration screen against the real admin API. Set ADMIN_SHOTS_DIR to save
// screenshots for visual review (LES-025).
const SHOTS = process.env.ADMIN_SHOTS_DIR;
const WIDTHS = [320, 375, 768, 1024, 1440];

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/delivery-${name}-${width}.png`, fullPage: true });
}

async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const el = document.documentElement;
    const regions = Array.from(document.querySelectorAll('main [role="region"]'));
    return Math.max(
      el.scrollWidth - el.clientWidth,
      ...regions.map((r) => r.scrollWidth - r.clientWidth),
    );
  });
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const width of WIDTHS) {
  test.describe(`delivery at ${width}px`, () => {
    test.use({ storageState: OWNER_STATE, viewport: { width, height: 800 } });

    test('create, edit, deactivate, activate and report conflicts', async ({ page }) => {
      const zone = `E2E zona ${width}`;
      const city = `E2Eşəhər${width}`;
      const code = `e2e-pickup-${width}`;
      const method = `E2E götürmə ${width}`;
      const point = `E2E məntəqə ${width}`;
      const dialog = page.getByRole('dialog').first();
      const save = dialog.getByRole('button', { name: 'Yadda saxla' });
      const actions = (name: string) =>
        page.getByRole('group', { name: `${name} üçün əməliyyatlar`, exact: true });

      await page.goto(`${ADMIN}/admin/catdirilma`);
      await expect(page.getByRole('heading', { level: 1, name: 'Çatdırılma' })).toBeVisible();
      await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
      await shot(page, 'initial', width);

      // Zone: empty submit, then create.
      await page.getByRole('button', { name: 'Yeni zona' }).click();
      await save.click();
      await expect(dialog.getByRole('alert')).toContainText('Ad: Bu sahə boş ola bilməz.');
      await shot(page, 'zone-error', width);
      await expectNoAxeViolations(page);
      await dialog.locator('#dlv-az-name').fill(zone);
      await dialog.getByLabel('Ərazilər').fill(`${city}, Mərkəz`);
      await save.click();
      await expect(page.getByText('Yaradıldı.')).toBeVisible();
      await expect(actions(zone)).toBeVisible();

      // The same area in another zone is rejected by the server.
      await page.getByRole('button', { name: 'Yeni zona' }).click();
      await dialog.locator('#dlv-az-name').fill('Başqa zona');
      await dialog.getByLabel('Ərazilər').fill(`${city}, Mərkəz`);
      await save.click();
      await expect(dialog.getByText('artıq bir zonaya daxildir').first()).toBeVisible();
      await shot(page, 'zone-conflict', width);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Ataraq çıx' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();

      // Method, then a duplicate code.
      await page.getByRole('button', { name: 'Yeni üsul' }).click();
      await dialog.getByLabel('Kod').fill(code);
      await dialog.getByLabel('Növ').selectOption('pickup');
      await dialog.locator('#dlv-az-name').fill(method);
      await shot(page, 'method-filled', width);
      await save.click();
      await expect(actions(method)).toBeVisible();
      await page.getByRole('button', { name: 'Yeni üsul' }).click();
      await dialog.getByLabel('Kod').fill(code);
      await dialog.locator('#dlv-az-name').fill('Başqa üsul');
      await save.click();
      await expect(dialog.getByText('Bu kod artıq istifadə olunur.').first()).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Ataraq çıx' }).click();

      // Rate: create, duplicate, edit.
      await page.getByRole('button', { name: 'Yeni tarif' }).click();
      await dialog.getByLabel('Üsul').selectOption({ label: method });
      await dialog.getByLabel('Zona').selectOption({ label: zone });
      await dialog.getByLabel('Qiymət (AZN)').fill('3,50');
      await save.click();
      const rate = `${method}, ${zone}`;
      await expect(actions(rate)).toBeVisible();
      await page.getByRole('button', { name: 'Yeni tarif' }).click();
      await dialog.getByLabel('Üsul').selectOption({ label: method });
      await dialog.getByLabel('Zona').selectOption({ label: zone });
      await dialog.getByLabel('Qiymət (AZN)').fill('4');
      await save.click();
      await expect(dialog.getByText('tarif artıq var').first()).toBeVisible();
      await shot(page, 'rate-conflict', width);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Ataraq çıx' }).click();
      await actions(rate).getByRole('button', { name: 'Redaktə et' }).click();
      await dialog.getByLabel('Pulsuz çatdırılma həddi (AZN)').fill('50');
      await save.click();
      await expect(page.getByRole('row').filter({ hasText: zone }).last()).toContainText(
        '50,00 AZN',
      );

      // Pickup point: create and edit.
      await page.getByRole('button', { name: 'Yeni məntəqə' }).click();
      await dialog.getByLabel('Üsul').selectOption({ label: method });
      await dialog.locator('#dlv-az-name').fill(point);
      await dialog.locator('#dlv-az-address').fill('Nizami küçəsi 10');
      await dialog.locator('#dlv-az-hours').fill('10:00-19:00');
      await save.click();
      await expect(actions(point)).toBeVisible();
      await actions(point).getByRole('button', { name: 'Redaktə et' }).click();
      await dialog.locator('#dlv-az-address').fill('Nizami küçəsi 12');
      await shot(page, 'point-edit', width);
      await save.click();
      await expect(page.getByText('Yadda saxlanıldı.')).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: point })).toContainText(
        'Nizami küçəsi 12',
      );

      // Edit the zone and the method, then toggle every record that has a status.
      for (const name of [zone, method]) {
        await actions(name).getByRole('button', { name: 'Redaktə et' }).click();
        await dialog.locator('#dlv-az-name').fill(`${name} yeni`);
        await save.click();
        await expect(actions(`${name} yeni`)).toBeVisible();
      }
      for (const name of [`${zone} yeni`, `${method} yeni`, point]) {
        await actions(name).getByRole('button', { name: 'Deaktiv et' }).click();
        await expect(page.getByText('Deaktiv edildi.')).toBeVisible();
        await actions(name).getByRole('button', { name: 'Aktiv et', exact: true }).click();
        await expect(page.getByText('Aktiv edildi.', { exact: true })).toBeVisible();
      }

      await shot(page, 'filled', width);
      await expectNoOverflow(page);
      await expectNoAxeViolations(page);

      // Rates have no status; they are deleted after a confirmation.
      await actions(`${method} yeni, ${zone} yeni`).getByRole('button', { name: 'Sil' }).click();
      await expect(dialog.getByRole('button', { name: 'Ləğv et' })).toBeFocused();
      await shot(page, 'rate-delete', width);
      await dialog.getByRole('button', { name: 'Sil' }).click();
      await expect(page.getByText('Tarif silindi.')).toBeVisible();
    });
  });
}

test.describe('delivery without delivery.write', () => {
  test.use({ storageState: SUPPORT_STATE, viewport: { width: 1024, height: 800 } });

  test('is read only', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/catdirilma`);
    await expect(page.getByRole('heading', { level: 1, name: 'Çatdırılma' })).toBeVisible();
    await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Yeni / })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Deaktiv et' })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
});

test.describe('delivery version conflicts (412)', () => {
  test.use({ storageState: OWNER_STATE, viewport: { width: 1024, height: 800 } });

  test('dialog, toggle and rate delete on a stale version', async ({ page, context }) => {
    const other = await context.newPage();
    const zone = 'E2E konflikt zonası';
    const method = 'E2E konflikt üsulu';
    const actions = (p: Page, name: string) =>
      p.getByRole('group', { name: `${name} üçün əməliyyatlar`, exact: true });
    const dialogOf = (p: Page) => p.getByRole('dialog').first();
    const save = (p: Page) => dialogOf(p).getByRole('button', { name: 'Yadda saxla' });
    const edit = (p: Page, name: string) =>
      actions(p, name).getByRole('button', { name: 'Redaktə et' }).click();
    const rename = async (p: Page, from: string, to: string) => {
      await edit(p, from);
      await dialogOf(p).locator('#dlv-az-name').fill(to);
      await save(p).click();
      await expect(actions(p, to)).toBeVisible();
    };

    await page.goto(`${ADMIN}/admin/catdirilma`);
    await page.getByRole('button', { name: 'Yeni zona' }).click();
    await dialogOf(page).locator('#dlv-az-name').fill(zone);
    await save(page).click();
    await expect(actions(page, zone)).toBeVisible();
    await other.goto(`${ADMIN}/admin/catdirilma`);

    // Dialog: "show the new version" replaces the draft.
    await edit(page, zone);
    await rename(other, zone, `${zone} B`);
    await dialogOf(page).locator('#dlv-az-name').fill(`${zone} A`);
    await save(page).click();
    await expect(dialogOf(page).getByText('sizin dəyişikliklər saxlanıb')).toBeVisible();
    await expect(dialogOf(page).locator('#dlv-az-name')).toHaveValue(`${zone} A`);
    await dialogOf(page).getByRole('button', { name: 'Yeni versiyanı göstər' }).click();
    await expect(dialogOf(page).locator('#dlv-az-name')).toHaveValue(`${zone} B`);

    // Dialog: "apply my changes" saves against the new version.
    await rename(other, `${zone} B`, `${zone} C`);
    await dialogOf(page).locator('#dlv-az-name').fill(`${zone} A`);
    await save(page).click();
    await dialogOf(page).getByRole('button', { name: 'Dəyişikliklərimi tətbiq et' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(actions(page, `${zone} A`)).toBeVisible();

    // Row toggle on a stale version changes nothing and reloads the list.
    await other.reload();
    await rename(other, `${zone} A`, `${zone} D`);
    await actions(page, `${zone} A`).getByRole('button', { name: 'Deaktiv et' }).click();
    await expect(page.getByText('heç nə dəyişmədi')).toBeVisible();
    await expect(
      actions(page, `${zone} D`).getByRole('button', { name: 'Deaktiv et' }),
    ).toBeVisible();

    // Rate delete on a stale version keeps the rate.
    await page.getByRole('button', { name: 'Yeni üsul' }).click();
    await dialogOf(page).getByLabel('Kod').fill('e2e-conflict');
    await dialogOf(page).locator('#dlv-az-name').fill(method);
    await save(page).click();
    await expect(actions(page, method)).toBeVisible();
    await page.getByRole('button', { name: 'Yeni tarif' }).click();
    await dialogOf(page).getByLabel('Üsul').selectOption({ label: method });
    await dialogOf(page)
      .getByLabel('Zona')
      .selectOption({ label: `${zone} D` });
    await dialogOf(page).getByLabel('Qiymət (AZN)').fill('3');
    await save(page).click();
    const rate = `${method}, ${zone} D`;
    await expect(actions(page, rate)).toBeVisible();
    await other.reload();
    await edit(other, rate);
    await dialogOf(other).getByLabel('Qiymət (AZN)').fill('7');
    await save(other).click();
    await expect(other.getByText('Yadda saxlanıldı.')).toBeVisible();
    await actions(page, rate).getByRole('button', { name: 'Sil' }).click();
    await dialogOf(page).getByRole('button', { name: 'Sil' }).click();
    await expect(page.getByText('heç nə dəyişmədi')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: method }).first()).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: '7,00 AZN' })).toBeVisible();

    // No underlined text anywhere on the screen, including the error summary links.
    await page.getByRole('button', { name: 'Yeni tarif' }).click();
    await save(page).click();
    await expect(dialogOf(page).getByRole('alert')).toBeVisible();
    const underlined = await page.evaluate(() =>
      Array.from(document.querySelectorAll('body *'))
        .filter((el) => getComputedStyle(el).textDecorationLine.includes('underline'))
        .map((el) => el.outerHTML.slice(0, 80)),
    );
    expect(underlined).toEqual([]);
  });
});
