import { expect, test } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';

// MG-145: every footer link resolves to a real page with one h1 and a main landmark (az and en).
const SHOTS = process.env['HOME_SHOTS'];

for (const prefix of ['', '/en']) {
  test(`footer links resolve (${prefix || 'az'})`, async ({ page }) => {
    await page.goto(`${E2E_APP_ORIGIN}${prefix}/`);
    const hrefs = await page
      .locator('footer nav:nth-of-type(n+2) a')
      .evaluateAll((els) => els.map((a) => (a as HTMLAnchorElement).getAttribute('href')!));
    expect(hrefs.length).toBe(6);
    for (const href of hrefs) {
      const response = await page.goto(`${E2E_APP_ORIGIN}${href}`);
      expect(response?.status(), href).toBe(200);
      await expect(page.locator('main')).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    }
  });
}

test('placeholder page shows the sample note', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`${E2E_APP_ORIGIN}/catdirilma`);
  await expect(page.getByText('Nümunə mətn')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/content-375.png`, fullPage: true });
});
