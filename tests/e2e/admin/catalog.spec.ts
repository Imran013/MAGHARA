import { mkdirSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';
import { ADMIN, OWNER_STATE, SUPPORT_STATE, expectNoAxeViolations } from '../helpers';

// MG-114 (F1, F2): catalog navigation gating and the brands screen against the real admin API.
// Set ADMIN_SHOTS_DIR to save screenshots of every state for visual review (LES-025).
const SHOTS = process.env.ADMIN_SHOTS_DIR;
const WIDTHS = [320, 375, 768, 1024, 1440];
const ASSERT_WIDTHS = new Set([320, 768, 1024]);

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/catalog-${name}-${width}.png`, fullPage: true });
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });
}

async function settled(page: Page): Promise<void> {
  await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
}

async function openRail(page: Page, width: number): Promise<void> {
  if (width < 1024) await page.getByRole('button', { name: 'Menyu' }).click();
}

test.describe('catalog navigation without catalog.read', () => {
  test.use({ storageState: SUPPORT_STATE, viewport: { width: 1024, height: 800 } });

  test('hides the Kataloq group and shows 403 content on a direct URL', async ({ page }) => {
    await page.goto(`${ADMIN}/admin`);
    await expect(page.getByRole('main')).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Admin menyusu' });
    await expect(nav.getByRole('link', { name: 'Brendlər' })).toHaveCount(0);
    await expect(nav.getByText('Kataloq')).toHaveCount(0);
    for (const path of ['brendler', 'kateqoriyalar', 'atributlar']) {
      await page.goto(`${ADMIN}/admin/${path}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Giriş qadağandır' })).toBeVisible();
      await expect(page.getByText('Bu bölməyə giriş icazəniz yoxdur.')).toBeVisible();
    }
  });
});

for (const width of WIDTHS) {
  test.describe(`brands at ${width}px`, () => {
    test.use({ storageState: OWNER_STATE, viewport: { width, height: 800 } });

    test('rail group, breadcrumb and route stubs', async ({ page }) => {
      await page.goto(`${ADMIN}/admin/brendler`);
      await expect(page.getByRole('heading', { level: 1, name: 'Brendlər' })).toBeVisible();
      await openRail(page, width);
      const nav = page.getByRole('navigation', { name: 'Admin menyusu' });
      await expect(nav.getByText('Kataloq')).toBeVisible();
      await expect(nav.getByRole('link', { name: 'Brendlər' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      const crumbs = page.getByRole('navigation', { name: 'Naviqasiya' });
      await expect(crumbs.locator('[aria-current="page"]')).toHaveText('Brendlər');
      await shot(page, 'nav', width);
      await page.goto(`${ADMIN}/admin/kateqoriyalar`);
      await expect(page.getByRole('heading', { level: 1, name: 'Kateqoriyalar' })).toBeVisible();
      await expect(page.getByText('Bu ekran hazırlanır.')).toBeVisible();
      await page.goto(`${ADMIN}/admin/atributlar`);
      await expect(page.getByRole('heading', { level: 1, name: 'Atributlar' })).toBeVisible();
    });

    test('create, name-taken, edit, delete with axe and keyboard checks', async ({ page }) => {
      const name = `E2E Brend ${width}`;
      await page.goto(`${ADMIN}/admin/brendler`);
      await expect(page.getByRole('heading', { level: 1, name: 'Brendlər' })).toBeVisible();
      await settled(page);
      await shot(page, 'list-initial', width);

      // Empty submit: error summary with focus on it, then a link moves focus to the field.
      await page.getByRole('link', { name: 'Yeni brend' }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(dialog.getByRole('alert')).toContainText('1 xəta var');
      await shot(page, 'dialog-error', width);
      await dialog.getByRole('link', { name: 'Bu sahə boş ola bilməz.' }).click();
      await expect(dialog.getByLabel('Ad', { exact: true })).toBeFocused();

      // Backdrop click does not close a form dialog.
      await page.mouse.click(2, 2);
      await expect(dialog).toBeVisible();
      await expectNoAxeViolations(page);

      await dialog.getByLabel('Ad', { exact: true }).fill(name);
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Brend yaradıldı.')).toBeVisible();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('link', { name })).toBeVisible();
      // Focus returns to the new row link or the trigger that opened the dialog.
      await expect
        .poll(() =>
          page.evaluate(() => {
            const a = document.activeElement;
            return a?.textContent?.trim() ?? '';
          }),
        )
        .toMatch(new RegExp(`^(${name}|Yeni brend)$`));
      await settled(page);
      await shot(page, 'list-filled', width);
      if (ASSERT_WIDTHS.has(width)) expect(await overflow(page)).toBeLessThanOrEqual(0);
      await expectNoAxeViolations(page);

      // Same name again: server name-taken lands on the field and input is kept.
      await page.getByRole('link', { name: 'Yeni brend' }).first().click();
      await dialog.getByLabel('Ad', { exact: true }).fill(name.toLowerCase());
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(dialog.getByText('Bu ad artıq mövcuddur.').first()).toBeVisible();
      await expect(dialog.getByLabel('Ad', { exact: true })).toHaveValue(name.toLowerCase());
      await shot(page, 'dialog-name-taken', width);

      // Escape with edits asks first and defaults to the safe button; discard closes.
      await page.keyboard.press('Escape');
      const unsaved = page.getByRole('dialog', { name: 'Yadda saxlanmamış dəyişikliklər var' });
      await expect(unsaved).toBeVisible();
      await expect(unsaved.getByRole('button', { name: 'Qal' })).toBeFocused();
      await shot(page, 'dialog-unsaved', width);
      // Qal keeps the outer form open with its input.
      await unsaved.getByRole('button', { name: 'Qal' }).click();
      await expect(unsaved).toBeHidden();
      await expect(dialog.getByLabel('Ad', { exact: true })).toHaveValue(name.toLowerCase());
      await dialog.getByRole('button', { name: 'Ləğv et' }).click();
      await expect(unsaved).toBeVisible();
      await expect(unsaved.getByRole('button', { name: 'Qal' })).toBeFocused();
      await unsaved.getByRole('button', { name: 'Ataraq çıx' }).click();
      await expect(dialog).toBeHidden();

      // Edit through the keyboard-reachable row link.
      const row = page.getByRole('row').filter({ hasText: name });
      await page.getByRole('link', { name, exact: true }).click();
      await expect(dialog.getByLabel('Ad', { exact: true })).toHaveValue(name);
      await shot(page, 'dialog-edit', width);
      await page.mouse.click(2, 2);
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Ad', { exact: true }).fill(`${name} 2`);
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Yadda saxlanıldı.')).toBeVisible();
      await expect(page.getByRole('link', { name: `${name} 2`, exact: true })).toBeVisible();
      void row;

      // Delete: confirmation defaults to Ləğv et, then removes the row.
      await page
        .getByRole('group', { name: `${name} 2 üçün əməliyyatlar` })
        .getByRole('button', { name: 'Sil' })
        .click();
      const confirm = page.getByRole('dialog').filter({ hasText: 'silinəcək' });
      await expect(confirm.getByRole('button', { name: 'Ləğv et' })).toBeFocused();
      await shot(page, 'dialog-delete', width);
      await page.mouse.click(2, 2);
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: 'Sil' }).click();
      await expect(page.getByText('Brend silindi.')).toBeVisible();
      await expect(page.getByRole('link', { name: `${name} 2`, exact: true })).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name: 'Brendlər' })).toBeFocused();
    });

    test('loading, load error, 412 conflict and forbidden write states', async ({ page }) => {
      const brand = {
        id: '0198f2c0-0000-7000-8000-000000000001',
        name: 'Stub Brend',
        slug: 'stub-brend',
        productCount: 2,
        version: 3,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-02T10:00:00.000Z',
      };
      const problem = (slug: string, status: number) => ({
        status,
        contentType: 'application/problem+json',
        body: JSON.stringify({ type: `https://x/problems/${slug}`, status }),
      });

      // Loading: hold the list response.
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/api/v1/admin/brands**', async (route: Route) => {
        await gate;
        await route.fulfill(problem('internal', 500));
      });
      await page.goto(`${ADMIN}/admin/brendler`);
      await expect(page.getByRole('status').filter({ hasText: 'Yüklənir' })).toBeVisible();
      await shot(page, 'loading', width);
      release();
      await expect(page.getByRole('main').getByRole('alert')).toContainText('Məlumat yüklənmədi.');
      await shot(page, 'error', width);
      await page.unroute('**/api/v1/admin/brands**');

      let patches = 0;
      // 412 on save keeps the typed input and shows the banner.
      await page.route('**/api/v1/admin/brands**', async (route: Route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (request.method() === 'GET' && url.pathname.endsWith('/brands')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ items: [brand], nextCursor: null }),
          });
        }
        if (request.method() === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ...brand, name: 'Stub Brend Yeni', version: 4 }),
          });
        }
        if (request.method() === 'PATCH') {
          patches += 1;
          return route.fulfill(
            problem(patches === 1 ? 'version-mismatch' : 'forbidden', patches === 1 ? 412 : 403),
          );
        }
        return route.fulfill(problem('forbidden', 403));
      });
      await page.goto(`${ADMIN}/admin/brendler`);
      await page.getByRole('link', { name: 'Stub Brend', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Keçid (slug)').fill('stub-yeni');
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(dialog.getByRole('alert').filter({ hasText: 'başqa istifadəçi' })).toBeVisible();
      await expect(dialog.getByLabel('Keçid (slug)')).toHaveValue('stub-yeni');
      await expect(dialog.getByText('Serverdə dəyişib: Stub Brend Yeni')).toBeVisible();
      await shot(page, 'dialog-conflict', width);
      await expectNoAxeViolations(page);
      await dialog.getByRole('button', { name: 'Yeni versiyanı göstər' }).click();
      await expect(dialog.getByLabel('Ad', { exact: true })).toHaveValue('Stub Brend Yeni');

      // 403 on a write (permission removed mid-session): inline text, data intact.
      await dialog.getByLabel('Keçid (slug)').fill('stub-403');
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(dialog.getByText('Bu əməliyyat üçün icazəniz yoxdur.')).toBeVisible();
      await expect(dialog.getByLabel('Keçid (slug)')).toHaveValue('stub-403');
      await shot(page, 'dialog-forbidden-write', width);
    });
  });
}
