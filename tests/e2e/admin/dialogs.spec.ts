import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';
import { ADMIN, OWNER_STATE } from '../helpers';

// MG-106: form/confirmation dialogs survive backdrop clicks; keyboard focus in the permission matrix
// is never hidden under the sticky first column. Server responses are stubbed, nothing is mutated.
const SHOTS = process.env.ADMIN_SHOTS_DIR;

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
}

/** Screenshot, fit and backdrop-click check for an open dialog. */
async function holds(page: Page, dialog: Locator, name: string, width: number): Promise<void> {
  await expect(dialog).toBeVisible();
  await shot(page, name, width);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.mouse.click(2, 2);
  await expect(dialog).toBeVisible();
}

async function openEditableRole(page: Page): Promise<void> {
  await page.goto(`${ADMIN}/admin/rollar`);
  await page
    .getByRole('main')
    .getByRole('link', { name: /Manager/ })
    .click();
  await expect(page.getByRole('main').locator('tbody th').first()).toBeVisible();
}

test.use({ storageState: OWNER_STATE });

for (const width of [320, 375, 768, 1024, 1440]) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test('role-save confirm and step-up ignore backdrop clicks', async ({ page }) => {
      await page.route('**/api/v1/admin/roles/*', (route: Route) =>
        route.request().method() === 'PATCH'
          ? route.fulfill({
              status: 401,
              contentType: 'application/problem+json',
              body: JSON.stringify({ type: 'https://x/problems/two-factor-required' }),
            })
          : route.continue(),
      );
      await openEditableRole(page);
      await page.locator('textarea').fill('Yeni təsvir: şəxsi əməkdaşlar üçün');
      await page.getByRole('button', { name: 'Yadda saxla' }).click();
      const confirm = page.getByRole('dialog');
      await holds(page, confirm, 'role-confirm', width);
      await confirm.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByLabel('Doğrulama kodu')).toBeVisible();
      const stepUp = page.getByRole('dialog').filter({ has: page.getByLabel('Doğrulama kodu') });
      await page.getByLabel('Doğrulama kodu').fill('123');
      await holds(page, stepUp, 'step-up', width);
      await expect(page.getByLabel('Doğrulama kodu')).toHaveValue('123');
    });

    test('session-expiry warning ignores backdrop clicks', async ({ page }) => {
      await page.route('**/api/v1/admin/auth/me', (route) => {
        const at = new Date(Date.now() + 90_000).toISOString();
        return route.fulfill({ json: { session: { expiresAt: at, absoluteExpiresAt: at } } });
      });
      await page.goto(`${ADMIN}/admin/audit`);
      await holds(page, page.getByRole('dialog'), 'session-expiry', width);
    });

    test('keyboard-focused matrix checkbox is not under the sticky column', async ({ page }) => {
      await openEditableRole(page);
      const region = page.getByRole('region', { name: /İcazələr cədvəli/ });
      await region.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
      // Walk backwards through every checkbox, as a Shift+Tab user does after scrolling right.
      const boxes = region.locator('input[type=checkbox]:enabled');
      await boxes.last().focus();
      const hidden: string[] = [];
      for (let i = (await boxes.count()) - 1; i > 0; i--) {
        await page.keyboard.press('Shift+Tab');
        const covered = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          const r = el.getBoundingClientRect();
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return top === el ? null : el.getAttribute('aria-label');
        });
        if (covered) {
          if (hidden.length === 0) await shot(page, 'matrix-focus-hidden', width);
          hidden.push(covered);
        }
      }
      expect(hidden).toEqual([]);
    });
  });
}

test.describe('storefront auth forms at 320px', () => {
  test.use({ viewport: { width: 320, height: 800 }, storageState: { cookies: [], origins: [] } });

  for (const path of ['daxil-ol', 'qeydiyyat', 'sifre-berpasi']) {
    test(`${path} has no horizontal overflow`, async ({ page }) => {
      await page.goto(`${E2E_APP_ORIGIN}/hesab/${path}`);
      await expect(page.locator('form').first()).toBeVisible();
      await shot(page, `qa-store-${path}`, 320);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
    });
  }
});
