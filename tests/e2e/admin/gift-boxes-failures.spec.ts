import { expect, test } from '@playwright/test';
import { ADMIN, OWNER_STATE, expectNoAxeViolations } from '../helpers';

// MG-156 QA: 412 stale If-Match (mocked at the network edge) and the unsaved-changes leave dialog.
test.use({ storageState: OWNER_STATE, viewport: { width: 375, height: 800 } });

test('412 keeps the typed input; leaving with edits asks first', async ({ page }) => {
  const stamp = Date.now() % 100000;
  const pkg = `E2E-GBF-${stamp}`;
  await page.goto(`${ADMIN}/admin/hediyye-qutulari`);
  const made = await page.evaluate(async (sku) => {
    const r = await fetch('/api/v1/admin/packaging', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sku,
        capacitySlots: 3,
        priceMinor: 100,
        status: 'active',
        translations: { az: { name: `Qab ${sku}` } },
      }),
    });
    return r.status;
  }, pkg);
  expect(made).toBe(201);

  await page.getByRole('link', { name: 'Yeni qutu' }).first().click();
  await page.locator('#box-az-name').fill(`Konflikt qutusu ${stamp}`);
  await page.locator('#box-sku').fill(`GBF-${stamp}`);
  await page.locator('#box-price').fill('10');
  await page.locator('#box-packaging').selectOption({ label: `Qab ${pkg} (3 yuva)` });
  await page.getByRole('button', { name: 'Yadda saxla' }).click();
  await expect(page).toHaveURL(/\/admin\/hediyye-qutulari\/[0-9a-f-]{36}/);
  await expect(page.locator('#box-save')).toBeVisible();

  await page.route('**/api/v1/admin/gift-boxes/*', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 412,
          contentType: 'application/problem+json',
          body: JSON.stringify({
            type: 'https://x/problems/version-mismatch',
            title: 'x',
            status: 412,
          }),
        })
      : route.continue(),
  );
  await page.locator('#box-az-name').fill(`Konflikt qutusu ${stamp} yeni`);
  await page.locator('#box-save').click();
  await expect(page.getByText(/başqa istifadəçi tərəfindən dəyişdirilib/).first()).toBeVisible();
  await expect(page.locator('#box-az-name')).toHaveValue(`Konflikt qutusu ${stamp} yeni`);
  await expectNoAxeViolations(page);

  // Leaving with unsaved input asks first; the safe button has focus.
  await page.getByRole('link', { name: 'Siyahıya qayıt' }).click();
  const unsaved = page.getByRole('dialog', { name: 'Yadda saxlanmamış dəyişikliklər var' });
  await expect(unsaved.getByRole('button', { name: 'Qal' })).toBeFocused();
  await expectNoAxeViolations(page);
  await unsaved.getByRole('button', { name: 'Qal' }).click();
  await expect(page).toHaveURL(/\/admin\/hediyye-qutulari\/[0-9a-f-]{36}/);
  await page.getByRole('link', { name: 'Siyahıya qayıt' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Ataraq çıx' }).click();
  await expect(page).toHaveURL(/\/admin\/hediyye-qutulari$/);
});
