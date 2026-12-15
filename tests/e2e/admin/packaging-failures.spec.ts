import { expect, test } from '@playwright/test';
import { ADMIN, OWNER_STATE, expectNoAxeViolations } from '../helpers';

// MG-155 QA: 412 conflict and in-use delete, mocked at the network edge.
test.use({ storageState: OWNER_STATE, viewport: { width: 375, height: 800 } });

test('412 on save shows the banner and keeps input; in-use delete shows the alert', async ({
  page,
}) => {
  const sku = `E2E-PKGF-${Date.now() % 100000}`;
  await page.goto(`${ADMIN}/admin/qablasdirma`);
  await page.getByRole('link', { name: 'Yeni qablaşdırma' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('SKU', { exact: true }).fill(sku);
  await dialog.locator('#pkg-az-name').fill('Konflikt qutu');
  await dialog.getByLabel('Tutum (yuva sayı)').fill('3');
  await dialog.getByLabel('Qiymət (AZN)').fill('9');
  await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
  await expect(page.getByText('Qablaşdırma yaradıldı.')).toBeVisible();

  await page.route('**/api/v1/admin/packaging/*', (route) => {
    const m = route.request().method();
    if (m === 'PATCH')
      return route.fulfill({
        status: 412,
        contentType: 'application/problem+json',
        body: JSON.stringify({ type: 'https://x/problems/version-mismatch', title: 'x', status: 412 }),
      });
    if (m === 'DELETE')
      return route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'https://x/problems/conflict',
          title: 'x',
          status: 409,
          errors: [{ pointer: '/id', code: 'in-use' }],
        }),
      });
    return route.continue();
  });

  await page.getByRole('link', { name: 'Konflikt qutu', exact: true }).click();
  await dialog.locator('#pkg-az-name').fill('Konflikt qutu 2');
  await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
  await expect(
    dialog.getByRole('alert').filter({ hasText: 'başqa istifadəçi tərəfindən dəyişdirilib' }),
  ).toBeVisible();
  await expect(dialog.locator('#pkg-az-name')).toHaveValue('Konflikt qutu 2');
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Ataraq çıx' }).click();
  await expect(dialog).toBeHidden();

  await page
    .getByRole('group', { name: 'Konflikt qutu üçün əməliyyatlar' })
    .getByRole('button', { name: 'Sil' })
    .click();
  await page.getByRole('dialog').filter({ hasText: 'silinəcək' }).getByRole('button', { name: 'Sil' }).click();
  await expect(page.getByText('hədiyyə qutusunda istifadə olunur')).toBeVisible();
  await expectNoAxeViolations(page);

  await page.unroute('**/api/v1/admin/packaging/*');
  await page
    .getByRole('group', { name: 'Konflikt qutu üçün əməliyyatlar' })
    .getByRole('button', { name: 'Sil' })
    .click();
  await page.getByRole('dialog').filter({ hasText: 'silinəcək' }).getByRole('button', { name: 'Sil' }).click();
  await expect(page.getByText('Qablaşdırma silindi.')).toBeVisible();
});
