import { expect, test, type Page } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';

// MG-111: motion.md "Page transitions": scroll to top, focus the h1, announce the title on a client route change.
const HOME = `${E2E_APP_ORIGIN}/`;
const announcer = '[data-route-announcer]';

const footerLink = (page: Page) => page.locator('footer a[href$="/elaqe"]');

test.use({ viewport: { width: 1024, height: 600 } });

test('push: focus on h1 at once, scrolled to top, title announced, keyboard order intact', async ({
  page,
}) => {
  await page.goto(HOME);
  await expect(page.locator(announcer)).toHaveText('');
  await footerLink(page).scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await footerLink(page).click();
  await expect(page).toHaveURL(/\/elaqe/);
  const h1 = page.getByRole('heading', { level: 1 });
  await expect(h1).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator(announcer)).not.toHaveText('');
  const title = await page.title();
  await expect(page.locator(announcer)).toHaveText(title);
  // Next Tab moves on from the h1 (it adds no extra stop).
  await page.keyboard.press('Tab');
  await expect(h1).not.toBeFocused();
});

test('traverse: back keeps the browser scroll', async ({ page }) => {
  await page.goto(HOME);
  await footerLink(page).scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => window.scrollY);
  await footerLink(page).click();
  await expect(page).toHaveURL(/\/elaqe/);
  await page.goBack();
  await expect(page).toHaveURL(HOME);
  expect(y).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y - 5);
});
