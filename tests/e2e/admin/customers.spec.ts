import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';
import { ADMIN, OWNER_STATE, SUPPORT_STATE, expectNoAxeViolations } from '../helpers';

// MG-201: admin customers against the real API. Customers register through the storefront API. Set
// ADMIN_SHOTS_DIR to save screenshots of every state at five widths (LES-025).
const SHOTS = process.env['ADMIN_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1440];
const PASSWORD = 'correct horse battery staple 42';
const SUFFIX = Date.now();
const NAMES = ['Custtest Əliyev', 'Custtest Həsənov'];
const emailOf = (index: number) => `custtest${index}-${SUFFIX}@example.invalid`;

async function noOverflow(page: Page, name: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const el = document.documentElement;
    const boxes = [el, ...document.querySelectorAll('main [role="region"], dialog[open]')];
    return Math.max(...boxes.map((box) => box.scrollWidth - box.clientWidth));
  });
  expect(overflow, `${name} overflow`).toBeLessThanOrEqual(0);
}

/** Overflow, axe and a screenshot at every width. */
async function audit(page: Page, name: string): Promise<void> {
  const before = page.viewportSize()!;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await noOverflow(page, `${name} ${width}`);
    if (width === 320 || width === 1440) await expectNoAxeViolations(page);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width, height: Math.max(height, 800) });
      await page.screenshot({ path: `${SHOTS}/customers-${name}-${width}.png` });
    }
  }
  await page.setViewportSize(before);
}

const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const settledPage = (page: Page) =>
  expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);

test.describe.configure({ mode: 'serial', timeout: 180_000 });

test.beforeAll(async ({ request }) => {
  for (const [index, fullName] of NAMES.entries()) {
    const res = await request.post(`${E2E_APP_ORIGIN}/api/v1/auth/register`, {
      headers: {
        origin: E2E_APP_ORIGIN,
        'idempotency-key': randomUUID(),
        'x-forwarded-for': `10.201.0.${index + 1}`,
      },
      data: {
        email: emailOf(index),
        password: PASSWORD,
        fullName,
        termsAccepted: true,
        marketingConsent: false,
        locale: 'az',
      },
    });
    if (!res.ok()) throw new Error(`register: ${res.status()} ${await res.text()}`);
  }
});

test.describe('owner', () => {
  test.use({ storageState: OWNER_STATE, viewport: { width: 1280, height: 800 } });

  test('search, detail, disable and erasure request', async ({ page }) => {
    await page.goto(`${ADMIN}/admin`);
    await expect(page.getByRole('link', { name: 'Müştərilər' }).first()).toBeVisible();
    await page.goto(`${ADMIN}/admin/musteriler`);
    await expect(h1(page)).toHaveText('Müştərilər');
    await settledPage(page);
    await expect(page.getByRole('link', { name: NAMES[0]! })).toBeVisible();
    await audit(page, 'list');

    const search = page.getByLabel('Axtarış (ad, e-poçt və ya telefon)');
    await search.fill('C');
    await page.getByRole('button', { name: 'Tətbiq et' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'ən azı 2 simvol' })).toBeVisible();
    await audit(page, 'search-invalid');

    await search.fill('Həsənov');
    await page.getByRole('button', { name: 'Tətbiq et' }).click();
    await expect(page.getByRole('link', { name: NAMES[1]! })).toBeVisible();
    await expect(page.getByRole('link', { name: NAMES[0]! })).toHaveCount(0);
    await expect(page).toHaveURL(/q=/);

    await search.fill('zzzz-no-match');
    await page.getByLabel('Status').selectOption('disabled');
    await page.getByRole('button', { name: 'Tətbiq et' }).click();
    await expect(page.getByText('Filtrə uyğun müştəri yoxdur.')).toBeVisible();
    await audit(page, 'list-empty');
    await page.getByRole('button', { name: 'Təmizlə' }).click();

    await page.getByRole('link', { name: NAMES[0]! }).focus();
    await page.keyboard.press('Enter');
    await expect(h1(page)).toHaveText(NAMES[0]!);
    await settledPage(page);
    await expect(page.getByText(emailOf(0))).toBeVisible();
    await expect(page.getByText('Sifariş yoxdur.')).toBeVisible();
    await audit(page, 'detail');

    // Erasure request: note is required, then recorded.
    await page.getByRole('button', { name: 'Silmə sorğusunu qeyd et' }).click();
    const erase = page.getByRole('dialog', { name: 'Silmə sorğusunu qeyd et' });
    await erase.getByRole('button', { name: 'Sorğunu qeyd et' }).click();
    await expect(erase.getByText('Bu xana məcburidir.')).toBeVisible();
    await audit(page, 'erasure-errors');
    await erase.getByLabel('Sorğu harada və necə qəbul edilib').fill('E2E e-poçt ilə');
    await erase.getByRole('button', { name: 'Sorğunu qeyd et' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Silmə sorğusu qeyd edildi.' }),
    ).toBeFocused();

    // Disable: confirm dialog, then the disabled state shows and the button is gone.
    await page.getByRole('button', { name: 'Hesabı deaktiv et' }).click();
    const dialog = page.getByRole('dialog', { name: 'Hesabı deaktiv et' });
    await audit(page, 'disable-dialog');
    await dialog.getByLabel('Səbəb (istəyə bağlı)').fill('E2E sınaq');
    await dialog.getByRole('button', { name: 'Hesabı deaktiv et' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Hesab deaktiv edildi.' }),
    ).toBeFocused();
    await expect(page.getByText('Bu hesab deaktivdir.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hesabı deaktiv et' })).toHaveCount(0);
    await audit(page, 'disabled');

    await page.goto(`${ADMIN}/admin/musteriler/${randomUUID()}`);
    await expect(page.getByText('Belə müştəri yoxdur.')).toBeVisible();
    await audit(page, 'not-found');
  });

  test('export asks for a code and shows a failure', async ({ page }) => {
    let calls = 0;
    await page.route('**/api/v1/admin/customers/export*', (route) => {
      calls += 1;
      return route.fulfill({
        status: 401,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'https://api.maghara.az/problems/two-factor-required',
          title: 'x',
          status: 401,
        }),
      });
    });
    await page.goto(`${ADMIN}/admin/musteriler`);
    await settledPage(page);
    await page.getByLabel('Format').selectOption('csv');
    await page.getByRole('button', { name: 'İxracı endir' }).click();
    const step = page.getByRole('dialog', { name: 'İki addımlı doğrulama' });
    await expect(step).toBeVisible();
    await audit(page, 'export-stepup');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alert').filter({ hasText: 'təsdiq tələb olunur' })).toBeVisible();
    expect(calls).toBe(1);
    await audit(page, 'export-failed');
  });

  test('export downloads a file', async ({ page }) => {
    await page.route('**/api/v1/admin/customers/export*', (route) =>
      route.fulfill({
        status: 200,
        headers: {
          'content-type': 'text/csv',
          'content-disposition': 'attachment; filename="customers.csv"',
        },
        body: 'id,email\n',
      }),
    );
    await page.goto(`${ADMIN}/admin/musteriler`);
    await settledPage(page);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'İxracı endir' }).click();
    expect((await download).suggestedFilename()).toBe('customers.csv');
    await expect(page.getByText('İxrac endirildi.')).toBeVisible();
  });

  test('load failure and loading states', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await page.route('**/api/v1/admin/customers?*', async (route) => {
      await held;
      await route.abort();
    });
    await page.goto(`${ADMIN}/admin/musteriler`);
    await expect(page.getByRole('main').locator('[class*="skeleton"]')).not.toHaveCount(0);
    await audit(page, 'loading');
    release();
    await expect(page.getByText('Məlumat yüklənmədi.')).toBeVisible();
    await audit(page, 'load-failed');
  });
});

test.describe('read-only staff', () => {
  test.use({ storageState: SUPPORT_STATE, viewport: { width: 320, height: 800 } });

  test('reads but offers no actions or export', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/musteriler`);
    await settledPage(page);
    await expect(page.getByRole('button', { name: 'İxracı endir' })).toHaveCount(0);
    await page.getByRole('link', { name: NAMES[1]! }).click();
    await expect(h1(page)).toHaveText(NAMES[1]!);
    await settledPage(page);
    for (const name of ['Hesabı deaktiv et', 'Silmə sorğusunu qeyd et']) {
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
    await audit(page, 'read-only');
  });
});
