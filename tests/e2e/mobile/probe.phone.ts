import { expect, test } from '@playwright/test';
import { ownClientIp } from '../helpers';

// MG-180 follow-up checks. Results are printed, not asserted, so one defect does not hide another.
test.beforeEach(async ({ page }) => ownClientIp(page));

test('probe: text 200%, short menu and filters, builder filters, box stock', async ({ page }) => {
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 667 });
    for (const path of [
      '/',
      '/kataloq',
      '/hediyye-qutulari',
      '/mehsul/e2e-shop-kise',
      '/hediyye-qutulari/e2e-uzun-dest',
      '/hediyye-tap',
      '/sebet',
      '/sifaris',
      '/oz-qutunu-yarat',
    ]) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await page.waitForTimeout(200);
      const wide = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const over = document.documentElement.scrollWidth - vw;
        const names = [...document.querySelectorAll('body *')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const parent = el.parentElement!.getBoundingClientRect();
            return r.width > 1 && r.right > vw + 1 && parent.right <= vw + 1;
          })
          .map((el) => `${el.tagName}.${(el.getAttribute('class') ?? '').split(' ')[0]}`);
        return { over, names: [...new Set(names)].slice(0, 6) };
      });
      console.log('TEXT200', width, path, JSON.stringify(wide));
      await page.screenshot({
        path: `test-results/mg180-shots/${test.info().project.name}-text200-${width}${path.replaceAll('/', '_')}.png`,
        fullPage: true,
        scale: 'css',
      });
    }
  }

  await page.setViewportSize({ width: 375, height: 340 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('button[aria-controls][aria-expanded]').first().tap();
  const last = page.locator('nav a:visible').filter({ hasText: 'Hədiyyə tap' }).first();
  await last.scrollIntoViewIfNeeded();
  console.log(
    'MENU-SHORT last link in viewport',
    await last.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 1),
  );

  await page.goto('/kataloq/e2e-shop-kat', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Filtrlər', exact: true }).tap();
  const apply = page.getByRole('dialog').getByRole('button', { name: 'Tətbiq et' });
  await apply.scrollIntoViewIfNeeded();
  await expect(apply).toBeInViewport();
  console.log('FILTERS-SHORT apply reachable');

  console.log('SELECT', JSON.stringify(await page.locator('main select').first().boundingBox()));

  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/oz-qutunu-yarat', { waitUntil: 'networkidle' });
  await page.getByRole('radio', { name: /E2E Alış qutusu/ }).check();
  await page.getByRole('button', { name: 'Davam et', exact: true }).tap();
  await page.getByRole('button', { name: 'Filtrlər', exact: true }).tap();
  const inputs = await page
    .locator('input:visible:not([type=radio]):not([type=checkbox])')
    .evaluateAll((els) =>
      els.map((el) => [getComputedStyle(el).fontSize, el.getBoundingClientRect().height]),
    );
  console.log('BUILDER-FILTER inputs', JSON.stringify(inputs));
  await page.screenshot({
    path: `test-results/mg180-shots/${test.info().project.name}-builder-filters-375.png`,
    scale: 'css',
  });

  const results = await page.request.get('/api/v1/discovery/results?locale=az');
  const body = await results.text();
  const { items } = JSON.parse(body) as { items: { slug: string; inStock: boolean }[] };
  console.log('DISCOVERY', results.status(), items.map((i) => `${i.slug}:${i.inStock}`).join(' '));
  for (const slug of ['e2e-shop-dest', 'e2e-uzun-dest']) {
    await page.goto(`/hediyye-qutulari/${slug}`, { waitUntil: 'networkidle' });
    console.log(
      'BOXPAGE',
      slug,
      await page
        .getByText(/Stokda (var|yoxdur)/)
        .first()
        .textContent(),
    );
  }
});
