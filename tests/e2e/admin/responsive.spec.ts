import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, OWNER_STATE, SIGNED_OUT, SUPPORT_STATE, ownClientIp, state } from '../helpers';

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

/** Waits until skeleton placeholders are gone so screenshots and assertions see the real content. */
async function settled(page: Page): Promise<void> {
  await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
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
          await settled(page);
          await shot(page, name, width);
          if (ASSERT_WIDTHS.has(width)) expect(await overflow(page)).toBeLessThanOrEqual(0);
        });
      }

      test('sibling pages share the header position and control heights', async ({ page }) => {
        const tops: number[] = [];
        for (const [, path] of PAGES) {
          await page.goto(`${ADMIN}/admin${path}`);
          await settled(page);
          tops.push(Math.round((await page.locator('main h1').boundingBox())!.y));
          // Text inputs, selects and date inputs in one toolbar share one height.
          const heights = await page
            .locator('main input:not([type=checkbox]), main select')
            .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
          expect(new Set(heights).size).toBeLessThanOrEqual(1);
          // Links and row buttons are never underlined.
          const underlined = await page
            .locator('main a, main button')
            .evaluateAll(
              (els) => els.filter((e) => getComputedStyle(e).textDecorationLine !== 'none').length,
            );
          expect(underlined).toBe(0);
        }
        expect(tops).toEqual(tops.map(() => tops[0]));
      });

      test('user table cells do not break words and actions align', async ({ page }) => {
        await page.goto(`${ADMIN}/admin/istifadeciler`);
        await settled(page);
        await shot(page, 'istifadeciler-loaded', width);
        const lines = await page
          .locator('main tbody tr')
          .first()
          .locator('td')
          .evaluateAll((tds) =>
            tds.slice(0, 4).map((td) => {
              const r = document.createRange();
              r.selectNodeContents(td);
              return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size;
            }),
          );
        // Email, role and last login stay on one line (the table scrolls instead of breaking text).
        expect(lines[0]).toBe(1);
        expect(lines[1]).toBe(1);
        const rows = await page
          .locator('main tbody tr')
          .evaluateAll((trs) => trs.map((tr) => Math.round(tr.getBoundingClientRect().height)));
        expect(new Set(rows).size).toBeLessThanOrEqual(1);
      });

      test('users empty filter state and rail/menu states', async ({ page }) => {
        await page.goto(`${ADMIN}/admin/istifadeciler`);
        await settled(page);
        await page.getByLabel('Ad və ya e-poçt ilə axtar').fill('zzzz-no-match');
        await expect(page.locator('main [class*="notice"]')).toBeVisible();
        await shot(page, 'istifadeciler-empty', width);
        if (ASSERT_WIDTHS.has(width)) expect(await overflow(page)).toBeLessThanOrEqual(0);
        const menu = page.getByRole('button', { name: /Menyu/ });
        if (await menu.isVisible()) {
          await menu.click();
          await shot(page, 'mobile-menu', width);
        } else {
          await page
            .getByRole('button', { name: /yığ|collapse/i })
            .first()
            .click();
          await shot(page, 'rail-collapsed', width);
        }
        if (ASSERT_WIDTHS.has(width)) expect(await overflow(page)).toBeLessThanOrEqual(0);
      });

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
        await settled(page);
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

      test('confirmation dialogs ignore backdrop clicks and fit', async ({ page }) => {
        await page.goto(`${ADMIN}/admin/istifadeciler`);
        await page.getByRole('button', { name: 'Dəvət et' }).click();
        const invite = page.getByRole('dialog', { name: 'İstifadəçini dəvət et' });
        await expect(invite).toBeVisible();
        await page.mouse.click(2, 2);
        await expect(invite).toBeVisible();
        await page.keyboard.press('Escape');
        await settled(page);
        await page.locator('main tbody button:enabled').first().click();
        const confirm = page.getByRole('dialog');
        await expect(confirm).toBeVisible();
        await shot(page, 'confirm', width);
        await page.mouse.click(2, 2);
        await expect(confirm).toBeVisible();
      });

      test('audit drawer closes on backdrop click and dates are numeric', async ({ page }) => {
        await page.goto(`${ADMIN}/admin/audit`);
        await settled(page);
        await expect(
          page
            .getByRole('main')
            .getByRole('cell', { name: /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2}$/ })
            .first(),
        ).toBeVisible();
        const opener = page.getByRole('button', { name: 'Ətraflı' }).first();
        await opener.click();
        const drawer = page.getByRole('dialog', { name: 'Audit qeydi' });
        await expect(drawer).toBeVisible();
        await drawer.getByRole('button', { name: 'Bağla' }).click();
        await expect(drawer).toBeHidden();
        await expect(opener).toBeFocused();
        await opener.click();
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
        await expect(opener).toBeFocused();
        await opener.click();
        const box = (await drawer.boundingBox())!;
        // A press inside that is released on the backdrop (text selection) keeps the drawer open.
        await page.mouse.move(box.x + box.width / 2, box.y + 300);
        await page.mouse.down();
        await page.mouse.move(2, 300);
        await page.mouse.up();
        await expect(drawer).toBeVisible();
        expect(box.x).toBeGreaterThan(4);
        await page.mouse.click(2, 300);
        await expect(drawer).toBeHidden();
        await expect(opener).toBeFocused();
      });

      test('permission matrix keeps its first column sticky', async ({ page }) => {
        await page.goto(`${ADMIN}/admin/rollar`);
        await settled(page);
        await page.getByRole('main').getByRole('link').first().click();
        const cell = page.getByRole('main').locator('tbody th').first();
        await expect(cell).toBeVisible();
        const style = await cell.evaluate((el) => {
          const c = getComputedStyle(el);
          return { position: c.position, bg: c.backgroundColor };
        });
        expect(style.position).toBe('sticky');
        expect(style.bg).not.toBe('rgba(0, 0, 0, 0)');
        await shot(page, 'matrix', width);
        // Scrolled to the far end, the first column has not moved.
        const before = (await cell.boundingBox())!.x;
        await page
          .getByRole('region', { name: /İcazələr cədvəli/ })
          .evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
        expect(Math.abs((await cell.boundingBox())!.x - before)).toBeLessThanOrEqual(1);
        await shot(page, 'matrix-scrolled', width);
      });

      test('audit drawer fits the viewport', async ({ page }) => {
        await page.goto(`${ADMIN}/admin/audit`);
        await settled(page);
        await page.getByRole('button', { name: 'Ətraflı' }).first().click();
        const drawer = page.getByRole('dialog', { name: 'Audit qeydi' });
        await expect(drawer).toBeVisible();
        await shot(page, 'drawer', width);
        // Drawer content stays inside its own box (the page-level check cannot see this).
        expect(await drawer.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
          0,
        );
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

// Signed-out and restricted screens, viewed at every width (screenshots) with an overflow check at narrow ones.
test.describe('admin signed-out and restricted screens', () => {
  for (const width of WIDTHS) {
    test.describe(`${width}px`, () => {
      test.use({ viewport: { width, height: 800 } });

      test('sign-in, TOTP step and token screens fit', async ({ browser }) => {
        const ctx = await browser.newContext({
          storageState: SIGNED_OUT,
          viewport: { width, height: 800 },
        });
        const page = await ctx.newPage();
        await ownClientIp(page);
        const owner = state().signer;
        await page.goto(`${ADMIN}/admin/giris`);
        await expect(page.getByLabel('E-poçt')).toBeVisible();
        await shot(page, 'giris', width);
        if (ASSERT_WIDTHS.has(width)) expect(await overflow(page)).toBeLessThanOrEqual(0);
        await page.getByLabel('E-poçt').fill(owner.email);
        await page.getByLabel('Şifrə', { exact: true }).fill(owner.password);
        await page.getByRole('button', { name: 'Daxil ol' }).click();
        await expect(page.getByLabel('Doğrulama kodu')).toBeVisible();
        await shot(page, 'giris-totp', width);
        if (ASSERT_WIDTHS.has(width)) expect(await overflow(page)).toBeLessThanOrEqual(0);
        for (const [name, path] of [
          ['davet', '/admin/davet'],
          ['sifre-berpasi', '/admin/sifre-berpasi'],
        ] as const) {
          await page.goto(`${ADMIN}${path}`);
          await expect(page.locator('#main')).toBeVisible();
          await shot(page, name, width);
          if (ASSERT_WIDTHS.has(width)) expect(await overflow(page)).toBeLessThanOrEqual(0);
        }
        await ctx.close();
      });

      test('forbidden state fits', async ({ browser }) => {
        const ctx = await browser.newContext({
          storageState: SUPPORT_STATE,
          viewport: { width, height: 800 },
        });
        const page = await ctx.newPage();
        await page.goto(`${ADMIN}/admin/rollar`);
        await expect(page.getByRole('main')).toBeVisible();
        await shot(page, 'forbidden', width);
        // Same header pattern as sibling pages: title in the shared header box, body text spaced below it.
        const h1 = (await page.locator('main h1').boundingBox())!;
        const p = (await page.locator('main p').first().boundingBox())!;
        expect(p.y - (h1.y + h1.height)).toBeGreaterThanOrEqual(8);
        if (ASSERT_WIDTHS.has(width)) expect(await overflow(page)).toBeLessThanOrEqual(0);
        await ctx.close();
      });
    });
  }
});
