import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../scripts/e2e/env';

// MG-221: DB-driven storefront content. Home (fallback hero), a footer CMS page and the 404 are
// axe-clean at every width, never overflow horizontally and carry no text underlines.
const SHOTS = process.env['CONTENT_SHOTS'];
const WIDTHS = [320, 375, 768, 1024, 1440];
const PAGES = [
  { name: 'home', path: '/', status: 200 },
  { name: 'cms', path: '/mexfilik-siyaseti', status: 200 },
  { name: 'cms-en', path: '/en/about', status: 200 },
  { name: 'notfound', path: '/yoxdur-bele-sehife', status: 404 },
  { name: 'notfound-en', path: '/en/no-such-page', status: 404 },
];

for (const width of WIDTHS) {
  for (const p of PAGES) {
    test(`${p.name} @${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const res = await page.goto(`${E2E_APP_ORIGIN}${p.path}`);
      expect(res?.status()).toBe(p.status);
      await expect(page.locator('main')).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual(
        [],
      );
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      const underlined = await page.evaluate(
        () =>
          [...document.querySelectorAll('a')].filter((a) =>
            getComputedStyle(a).textDecorationLine.includes('underline'),
          ).length,
      );
      expect(underlined).toBe(0);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${p.name}-${width}.png`, fullPage: true });
    });
  }
}

test('unknown CMS slug and nested path are 404, a draft page falls back to sample copy', async ({
  page,
}) => {
  expect((await page.goto(`${E2E_APP_ORIGIN}/a/b/c`))?.status()).toBe(404);
  expect((await page.goto(`${E2E_APP_ORIGIN}/qaytarma-siyaseti`))?.status()).toBe(404);
  await page.goto(`${E2E_APP_ORIGIN}/mexfilik-siyaseti`);
  await expect(page.getByText('hüquqi mətn deyil')).toBeVisible();
});
