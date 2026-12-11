import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, OWNER_STATE } from '../helpers';

// MG-096: no horizontal page overflow on any admin page, dialog or drawer at narrow widths.
// Set ADMIN_SHOTS_DIR to also save full-page screenshots for visual review.
const WIDTHS = [320, 375, 768, 1024, 1440];
const ASSERT_WIDTHS = new Set([320, 375, 768]);
const SHOTS = process.env.ADMIN_SHOTS_DIR;

const PAGES: ReadonlyArray<readonly [string, string]> = [
  ['dashboard', ''],
  ['istifadeciler', '/istifadeciler'],
  ['rollar', '/rollar'],
  ['audit', '/audit'],
];

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });
}

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true });
}

test.describe('admin responsive layout', () => {
  test.use({ storageState: OWNER_STATE });

  for (const width of WIDTHS) {
    test.describe(`${width}px`, () => {
      test.use({ viewport: { width, height: 800 } });

      for (const [name, path] of PAGES) {
        test(`${name} has no horizontal overflow`, async ({ page }) => {
          await page.goto(`${ADMIN}/admin${path}`);
          await expect(page.getByRole('main')).toBeVisible();
          await shot(page, name, width);
          if (ASSERT_WIDTHS.has(width)) expect(await overflow(page)).toBeLessThanOrEqual(0);
        });
      }

      test('dashboard shortcut cards share a row height', async ({ page }) => {
        await page.goto(`${ADMIN}/admin`);
        await expect(page.getByRole('main')).toBeVisible();
        const boxes = await page
          .getByRole('main')
          .getByRole('list')
          .first()
          .getByRole('link')
          .evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
        const rows = new Map<number, number[]>();
        for (const b of boxes)
          rows.set(Math.round(b.top), [...(rows.get(Math.round(b.top)) ?? []), b.height]);
        for (const heights of rows.values()) expect(new Set(heights.map(Math.round)).size).toBe(1);
      });

      test('roles editor has no horizontal overflow', async ({ page }) => {
        await page.goto(`${ADMIN}/admin/rollar`);
        await expect(page.getByRole('main')).toBeVisible();
        await page.getByRole('main').getByRole('link').first().click();
        await expect(page.getByRole('main').getByRole('checkbox').first()).toBeVisible();
        await shot(page, 'rollar-editor', width);
        if (ASSERT_WIDTHS.has(width)) expect(await overflow(page)).toBeLessThanOrEqual(0);
      });

      test('invite dialog fits the viewport', async ({ page }) => {
        await page.goto(`${ADMIN}/admin/istifadeciler`);
        await page.getByRole('button', { name: 'Dəvət et' }).click();
        const dialog = page.getByRole('dialog', { name: 'İstifadəçini dəvət et' });
        await expect(dialog).toBeVisible();
        await shot(page, 'dialog', width);
        if (ASSERT_WIDTHS.has(width)) {
          expect(await overflow(page)).toBeLessThanOrEqual(0);
          const box = await dialog.boundingBox();
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        }
      });

      test('audit drawer fits the viewport', async ({ page }) => {
        await page.goto(`${ADMIN}/admin/audit`);
        await page.getByRole('button', { name: 'Ətraflı' }).first().click();
        const drawer = page.getByRole('dialog', { name: 'Audit qeydi' });
        await expect(drawer).toBeVisible();
        await shot(page, 'drawer', width);
        if (ASSERT_WIDTHS.has(width)) {
          expect(await overflow(page)).toBeLessThanOrEqual(0);
          const box = await drawer.boundingBox();
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        }
      });
    });
  }
});
