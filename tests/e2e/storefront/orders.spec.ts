import { expect, test, type Page } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';
import { expectNoAxeViolations } from '../helpers';

// MG-191: order history, detail timeline, guest lookup and account deletion. Order endpoints are
// stubbed (no checkout needed); registration, login and deletion run against the real API.
const SHOTS = process.env['ORDERS_SHOTS'];
const PASSWORD = 'correct horse battery staple 42';
const money = (amountMinor: number) => ({ amountMinor, currency: 'AZN' });

function order(n: number, status = 'confirmed') {
  return {
    orderNumber: `MG-2026-${String(100000 + n)}`,
    status,
    paymentStatus: 'paid',
    deliveryStatus: 'preparing',
    total: money(4500 + n),
    placedAt: '2026-12-01T10:00:00.000Z',
  };
}

function detail(masked: boolean) {
  return {
    ...order(1),
    masked,
    totals: {
      subtotal: money(4000),
      discount: money(0),
      delivery: money(500),
      tax: money(0),
      total: money(4500),
    },
    lines: [
      {
        type: 'gift_box',
        name: 'Qış hədiyyə qutusu',
        sku: 'GB-1',
        unitPrice: money(4000),
        quantity: 1,
        lineTotal: money(4000),
        giftMessage: masked ? null : 'Ad günün mübarək',
        children: [{ name: 'Qara çay', sku: 'TEA-1', quantity: 2 }],
      },
    ],
    delivery: {
      type: 'courier',
      method: 'Standart',
      pickupPoint: null,
      status: 'out_for_delivery',
      trackingNote: 'Kuryer 15:00-a qədər gələcək',
      preparingAt: '2026-12-01T11:00:00.000Z',
      outForDeliveryAt: '2026-12-01T12:00:00.000Z',
      readyAt: null,
      deliveredAt: null,
    },
    contact: masked
      ? { name: 'A*** M***', email: null, phone: null }
      : { name: 'Aysel Məmmədova', email: 'a@example.invalid', phone: '+994501234567' },
    address: masked
      ? {
          recipientName: 'A*** M***',
          phone: null,
          city: 'Bakı',
          district: null,
          streetLine: null,
          building: null,
          apartment: null,
          notes: null,
        }
      : {
          recipientName: 'Aysel Məmmədova',
          phone: '+994501234567',
          city: 'Bakı',
          district: null,
          streetLine: 'Nizami küçəsi 10',
          building: null,
          apartment: null,
          notes: null,
        },
    timeline: [
      { kind: 'order', status: 'pending_payment', at: '2026-12-01T10:00:00.000Z' },
      { kind: 'payment', status: 'paid', at: '2026-12-01T10:02:00.000Z' },
      { kind: 'order', status: 'confirmed', at: '2026-12-01T10:02:05.000Z' },
    ],
  };
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

async function shoot(page: Page, name: string) {
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await overflow(page), `${name} overflows at ${width}`).toBeLessThanOrEqual(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    if (!SHOTS) continue;
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
}

test.use({ extraHTTPHeaders: { 'x-forwarded-for': '10.191.0.1' } });

test('guest lookup shows the masked view and handles errors', async ({ page }) => {
  await page.goto(`${E2E_APP_ORIGIN}/sifaris-axtar`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sifarişinizi tapın');
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'Sifarişi tap' }).click();
  await expect(page.locator('#lookup-orderNumber')).toBeFocused();
  await page.locator('#lookup-orderNumber').fill('MG-2026-100001');
  await page.locator('#lookup-email').fill('not-an-email');
  await page.getByRole('button', { name: 'Sifarişi tap' }).click();
  await expect(page.locator('#lookup-email')).toBeFocused();
  await shoot(page, 'lookup-validation');

  await page.locator('#lookup-email').fill('nobody@example.invalid');
  await page.getByRole('button', { name: 'Sifarişi tap' }).click();
  await expect(page.locator('main [role="alert"]')).toContainText('uyğun sifariş tapılmadı');
  await shoot(page, 'lookup-notfound');

  await page.getByLabel('Telefon', { exact: true }).check();
  await expect(page.locator('#lookup-phone')).toBeVisible();
  await page.getByLabel('E-poçt', { exact: true }).check();
  await page.locator('#lookup-email').fill('nobody@example.invalid');

  await page.route('**/api/v1/orders/lookup', (route) =>
    route.fulfill({ status: 429, headers: { 'retry-after': '600' } }),
  );
  await page.getByRole('button', { name: 'Sifarişi tap' }).click();
  await expect(page.locator('main [role="alert"]')).toContainText('10 dəqiqə');
  await page.unroute('**/api/v1/orders/lookup');

  await page.route('**/api/v1/orders/lookup', (route) =>
    route.fulfill({ status: 200, json: detail(true) }),
  );
  await page.getByRole('button', { name: 'Sifarişi tap' }).click();
  await expect(page.getByRole('heading', { name: 'MG-2026-100001' })).toBeFocused();
  await expect(page.getByText('məhdud görünüşdür')).toBeVisible();
  await expect(page.getByText('Kuryer 15:00-a qədər gələcək')).toBeVisible();
  await expect(page.getByText('a@example.invalid')).toHaveCount(0);
  await expect(page.getByText('+994501234567')).toHaveCount(0);
  await expect(page.getByText('Nizami')).toHaveCount(0);
  await expectNoAxeViolations(page);
  await shoot(page, 'lookup-masked');
});

test('history, detail, errors and account deletion', async ({ page, request }) => {
  test.setTimeout(120_000);
  const email = `orders-${Date.now()}@example.invalid`;
  const registered = await request.post(`${E2E_APP_ORIGIN}/api/v1/auth/register`, {
    headers: { origin: E2E_APP_ORIGIN },
    data: {
      email,
      password: PASSWORD,
      fullName: 'Aysel Məmmədova',
      termsAccepted: true,
      marketingConsent: false,
      locale: 'az',
    },
  });
  expect(registered.ok()).toBe(true);
  await page.goto(`${E2E_APP_ORIGIN}/hesab/daxil-ol`);
  await page.locator('input#email').fill(email);
  await page.locator('input#password').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/daxil-ol/);

  // Empty history is the real API answer for a new customer.
  await page.goto(`${E2E_APP_ORIGIN}/hesab`);
  const history = page.getByRole('region', { name: 'Sifarişlər' });
  await expect(history.getByText('Hələ heç bir sifariş')).toBeVisible();
  await shoot(page, 'history-empty');

  await page.route('**/api/v1/account/orders?*', (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    return route.fulfill({
      json: cursor
        ? { items: [order(3, 'completed')], nextCursor: null }
        : { items: [order(1), order(2, 'pending_payment')], nextCursor: 'c1' },
    });
  });
  await page.reload();
  await expect(history.getByRole('listitem')).toHaveCount(2);
  await expect(history.getByText('Ödəniş gözlənilir')).toBeVisible();
  await expectNoAxeViolations(page);
  await shoot(page, 'history');
  await history.getByRole('button', { name: 'Daha çox sifariş göstər' }).click();
  await expect(history.getByRole('listitem')).toHaveCount(3);
  await expect(history.getByRole('button', { name: 'Daha çox sifariş göstər' })).toHaveCount(0);

  // Detail: success, 404, 429.
  await page.route('**/api/v1/account/orders/MG-2026-100001', (route) =>
    route.fulfill({ json: detail(false) }),
  );
  await history.getByRole('link', { name: 'MG-2026-100001 sifarişinə bax' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sifariş MG-2026-100001');
  await expect(page.getByRole('heading', { name: 'Gediş' })).toBeVisible();
  await expect(page.getByText('Ödəniş: Ödənilib')).toBeVisible();
  await expect(page.getByText('Ad günün mübarək')).toBeVisible();
  await expectNoAxeViolations(page);
  // The route curtain must be idle before a screenshot.
  await expect(page.locator('[data-state="closing"], [data-state="opening"]')).toHaveCount(0);
  await shoot(page, 'detail');

  await page.route('**/api/v1/account/orders/MG-2026-100404', (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.goto(`${E2E_APP_ORIGIN}/hesab/sifarisler/MG-2026-100404`);
  await expect(page.locator('main [role="alert"]')).toContainText('tapa bilmədik');
  await expect(page.locator('main [role="alert"]')).toBeFocused();
  await shoot(page, 'detail-404');
  await page.route('**/api/v1/account/orders/MG-2026-100429', (route) =>
    route.fulfill({ status: 429, headers: { 'retry-after': '60' } }),
  );
  await page.goto(`${E2E_APP_ORIGIN}/hesab/sifarisler/MG-2026-100429`);
  await expect(page.locator('main [role="alert"]')).toContainText('1 dəqiqə');
  await shoot(page, 'detail-429');
  const bad = await page.goto(`${E2E_APP_ORIGIN}/hesab/sifarisler/not-an-order`);
  expect(bad?.status()).toBe(404);

  // History failure.
  await page.unroute('**/api/v1/account/orders?*');
  await page.route('**/api/v1/account/orders?*', (route) => route.fulfill({ status: 500 }));
  await page.goto(`${E2E_APP_ORIGIN}/hesab`);
  await expect(history.getByRole('button', { name: 'Sifarişləri yenidən yüklə' })).toBeVisible();
  await shoot(page, 'history-error');

  // Account deletion: wrong password keeps the account, right password signs out.
  const deletion = page.getByRole('region', { name: 'Hesabı sil' });
  await deletion.getByRole('button', { name: 'Hesabımı sil' }).press('Enter');
  await expect(deletion.locator('#deletion-currentPassword')).toBeVisible();
  await deletion.getByRole('button', { name: 'Hesabı birdəfəlik sil' }).click();
  await expect(deletion.locator('#deletion-currentPassword')).toBeFocused();
  await shoot(page, 'delete-validation');
  await deletion.locator('#deletion-currentPassword').fill('not the password at all');
  await deletion.getByRole('button', { name: 'Hesabı birdəfəlik sil' }).click();
  await expect(deletion.locator('[id$="-error"]')).toHaveText('Cari şifrə yanlışdır.');
  await expectNoAxeViolations(page);
  await shoot(page, 'delete-wrong');
  await deletion.locator('#deletion-currentPassword').fill(PASSWORD);
  await deletion.getByRole('button', { name: 'Hesabı birdəfəlik sil' }).click();
  await expect(page).toHaveURL(/\/hesab\/hesab-silindi/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hesab silindi');
  await expectNoAxeViolations(page);
  await shoot(page, 'deleted');
  await page.goto(`${E2E_APP_ORIGIN}/hesab`);
  await expect(page).toHaveURL(/daxil-ol/);
});
