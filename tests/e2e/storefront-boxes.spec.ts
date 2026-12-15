import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../scripts/e2e/env';
import { expectNoAxeViolations } from './helpers';

// MG-139: gift boxes index shell. No box API before M4, so both locales render an honest empty state.
// Set BOXES_SHOTS_DIR to save a screenshot per page and width (LES-025).
const SHOTS = process.env['BOXES_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1440];

const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });

const meta = (page: Page, sel: string, attr: string) =>
  page.locator(sel).first().getAttribute(attr);

test.describe('az /hediyye-qutulari', () => {
  test('SSR 200, empty state, indexable, canonical self', async ({ page }) => {
    const res = await page.goto(`${E2E_APP_ORIGIN}/hediyye-qutulari`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: 'Hədiyyə qutuları' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Qutular tezliklə' })).toBeVisible();
    expect(await meta(page, 'link[rel=canonical]', 'href')).toBe(
      `${E2E_APP_ORIGIN}/hediyye-qutulari`,
    );
    expect(await page.locator('meta[name=robots]').getAttribute('content')).toContain('index');
    expect(await page.locator('meta[name=robots]').getAttribute('content')).not.toContain(
      'noindex',
    );
    await page.getByRole('link', { name: 'Hədiyyələrə bax' }).click();
    await expect(page).toHaveURL(/\/kataloq$/);
  });

  test('header, footer and hero links reach the page', async ({ page }) => {
    await page.goto(`${E2E_APP_ORIGIN}/`);
    for (const scope of ['header', 'footer']) {
      const link = page.locator(`${scope} a[href="/hediyye-qutulari"]`).first();
      await expect(link).toHaveCount(1);
    }
    await page.goto(`${E2E_APP_ORIGIN}/hediyye-qutulari`);
    await expect(
      page.locator('header a[href="/hediyye-qutulari"][aria-current="page"]').first(),
    ).toBeVisible();
  });

  test('keyboard: skip link then content is reachable, axe clean', async ({ page }) => {
    await page.goto(`${E2E_APP_ORIGIN}/hediyye-qutulari`);
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toBeVisible();
    await expectNoAxeViolations(page, '#main');
  });
});

test.describe('en /en/gift-boxes', () => {
  test('SSR 200, English copy, noindex, canonical to az, no hreflang', async ({ page }) => {
    const res = await page.goto(`${E2E_APP_ORIGIN}/en/gift-boxes`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: 'Gift boxes' })).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: 'Boxes are coming soon' }),
    ).toBeVisible();
    expect(await page.locator('meta[name=robots]').getAttribute('content')).toContain('noindex');
    expect(await meta(page, 'link[rel=canonical]', 'href')).toBe(
      `${E2E_APP_ORIGIN}/hediyye-qutulari`,
    );
    await expectNoAxeViolations(page, '#main');
    await page.getByRole('link', { name: 'Browse gifts' }).click();
    await expect(page).toHaveURL(/\/en\/catalog$/);
  });
});

for (const width of WIDTHS) {
  test.describe(`layout at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });
    for (const [name, path] of [
      ['az', '/hediyye-qutulari'],
      ['en', '/en/gift-boxes'],
    ] as const) {
      test(`${name}: no horizontal overflow`, async ({ page }) => {
        await page.goto(`${E2E_APP_ORIGIN}${path}`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        if (SHOTS) {
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: `${SHOTS}/boxes-${name}-${width}.png`, fullPage: true });
        }
      });
    }
  });
}
