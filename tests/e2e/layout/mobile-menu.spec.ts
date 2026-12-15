import { expect, test } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';

// MG-147: mobile menu closes on Escape and returns focus; footer is one column below 40rem.
test.use({ viewport: { width: 375, height: 800 } });

test('mobile menu: Escape closes and returns focus to the toggle', async ({ page }) => {
  await page.goto(`${E2E_APP_ORIGIN}/`);
  const toggle = page.locator('button[aria-expanded][aria-controls]').first();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
});

test('footer link columns stack in one column at 375px', async ({ page }) => {
  await page.goto(`${E2E_APP_ORIGIN}/`);
  const lefts = await page
    .locator('footer nav')
    .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBe(1);
});
