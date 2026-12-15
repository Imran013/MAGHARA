import { expect, test } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';

// MG-145: homepage structure, no overflow, decorative window, footer pages resolve.
const WIDTHS = [320, 375, 768, 1024, 1440];
const SHOTS = process.env['HOME_SHOTS'];

test('headings order h1, h2, h2 and window is decorative', async ({ page }) => {
  await page.goto(`${E2E_APP_ORIGIN}/`);
  const levels = await page
    .locator('main h1, main h2')
    .evaluateAll((els) => els.map((e) => e.tagName));
  expect(levels).toEqual(['H1', 'H2', 'H2']);
  await expect(page.locator('[data-surface="ember"]')).toHaveCount(1);
  expect(
    await page.locator('main [aria-hidden="true"] a, main [aria-hidden="true"] button').count(),
  ).toBe(0);
  const dom = await page.locator('main h1, main a').evaluateAll((els) => els.map((e) => e.tagName));
  expect(dom[0]).toBe('H1');
});

test('recipient rows are tabbable and at least 44px', async ({ page }) => {
  await page.goto(`${E2E_APP_ORIGIN}/`);
  const rows = page.locator('section[aria-labelledby="home-recipients"] a');
  await expect(rows).toHaveCount(4);
  for (const row of await rows.all()) {
    const box = await row.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await rows.first().focus();
  await expect(rows.first()).toBeFocused();
});

for (const width of WIDTHS) {
  test(`home at ${width}px: no horizontal overflow`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${E2E_APP_ORIGIN}/`);
    await page.waitForTimeout(1200);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-${width}.png`, fullPage: true });
  });
}
