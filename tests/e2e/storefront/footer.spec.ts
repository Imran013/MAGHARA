import { expect, test } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';

// MG-111: the large footer wordmark must never overlap the link columns, at any width, on any storefront page.
const WIDTHS = [320, 375, 768, 1024, 1440];
const PAGES = [
  '/',
  '/hesab/daxil-ol',
  '/hesab/qeydiyyat',
  '/hesab/sifre-berpasi',
  '/hesab/tesdiq',
  '/kataloq',
  '/en',
];
const SHOTS = process.env['FOOTER_SHOTS'];

for (const width of WIDTHS) {
  test.describe(`footer at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    for (const path of PAGES) {
      test(`${path}: no overlap, no overflow`, async ({ page }) => {
        await page.goto(`${E2E_APP_ORIGIN}${path}`);
        const footer = page.locator('footer').first();
        await footer.scrollIntoViewIfNeeded();
        const boxes = await footer.evaluate((el) => {
          const r = (e: Element | null) => e?.getBoundingClientRect();
          const mark = r(el.querySelector('a > *'));
          const cols = r(el.querySelector('nav')?.parentElement ?? null);
          const links = [...el.querySelectorAll('nav a')].map((a) => r(a)!);
          return {
            mark: mark && { l: mark.left, r: mark.right, t: mark.top, b: mark.bottom },
            cols: cols && { l: cols.left, r: cols.right, t: cols.top, b: cols.bottom },
            links: links.map((b) => ({ l: b.left, r: b.right, t: b.top, b: b.bottom })),
            docOverflow:
              document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        expect(boxes.docOverflow).toBeLessThanOrEqual(0);
        expect(boxes.mark, 'footer wordmark not found').toBeTruthy();
        const m = boxes.mark!;
        expect(m.l).toBeGreaterThanOrEqual(0);
        expect(m.r).toBeLessThanOrEqual(width);
        for (const l of boxes.links) {
          const apart = m.r <= l.l || l.r <= m.l || m.b <= l.t || l.b <= m.t;
          expect(apart, `wordmark overlaps a footer link at ${width}px`).toBe(true);
          expect(l.r).toBeLessThanOrEqual(width);
        }
        if (SHOTS) {
          const name = `${path.replace(/\W+/g, '_') || 'home'}-${width}`;
          await footer.screenshot({ path: `${SHOTS}/${name}.png` });
        }
      });
    }
  });
}
