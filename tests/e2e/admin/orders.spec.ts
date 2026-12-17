import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  expect,
  request as pwRequest,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';
import { ADMIN, OWNER_STATE, SUPPORT_STATE, expectNoAxeViolations } from '../helpers';
import { solidPng } from '../helpers/png';

// MG-195: admin orders against the real API. Orders are placed through the storefront API. Set
// ADMIN_SHOTS_DIR to save screenshots of every state at five widths (LES-025).
const SHOTS = process.env['ADMIN_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1440];

interface Entity {
  id: string;
  version: number;
  variants: { id: string; inventory: { itemId: string } }[];
}

async function send<T>(
  ctx: APIRequestContext,
  url: string,
  data: unknown,
  version?: number,
): Promise<T> {
  const res = await ctx.post(url, {
    data,
    headers: {
      'idempotency-key': randomUUID(),
      ...(version === undefined ? {} : { 'if-match': `"${version}"` }),
    },
  });
  if (!res.ok()) throw new Error(`${url}: ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
}

const orders: string[] = [];
let product: Entity | undefined;

const ownerApi = () =>
  pwRequest.newContext({ storageState: OWNER_STATE, extraHTTPHeaders: { origin: ADMIN } });

/** A published product, a pickup method and two paid (confirmed) orders. */
async function seed(): Promise<void> {
  const owner = await ownerApi();
  const api = <T = Entity>(path: string, data: unknown, version?: number) =>
    send<T>(owner, `${ADMIN}/api/v1/admin${path}`, data, version);
  const cat = await api('/categories', {
    status: 'published',
    translations: {
      az: { name: 'E2E Sifariş', slug: 'e2e-ord-kat' },
      en: { name: 'E2E Orders', slug: 'e2e-ord-cat' },
    },
  });
  const up = await owner.post(`${ADMIN}/api/v1/admin/media`, {
    multipart: {
      file: { name: 'ord.png', mimeType: 'image/png', buffer: solidPng(600, 750, [70, 90, 50]) },
      altAz: 'E2E sifariş',
    },
  });
  const media = ((await up.json()) as { id: string }).id;
  let p = await api('/products', {
    translations: {
      az: { name: 'E2E Sifariş məhsulu', slug: 'e2e-ord-mehsul' },
      en: { name: 'E2E Order product', slug: 'e2e-ord-product' },
    },
    categoryIds: [cat.id],
    primaryCategoryId: cat.id,
    media: [media],
  });
  p = await api(`/products/${p.id}/variants`, { sku: 'E2E-ORD', priceMinor: 2500 }, p.version);
  const variant = p.variants[0]!;
  await api(`/inventory/${variant.inventory.itemId}/adjustments`, { delta: 20, reason: 'E2E' });
  product = await api(`/products/${p.id}/publish`, {}, p.version);

  const method = await api('/delivery/methods', {
    code: 'e2e-ord-pickup',
    type: 'pickup',
    translations: { az: { name: 'E2E sifariş götürməsi', leadTime: '1 gün' }, en: { name: 'Ord' } },
  });
  const zones = (await (await owner.get(`${ADMIN}/api/v1/admin/delivery/zones`)).json()) as {
    items: { id: string; areas: { city: string }[] }[];
  };
  const zone = zones.items.find((z) => z.areas.some((a) => a.city === 'Bakı'))!;
  await api('/delivery/rates', { methodId: method.id, zoneId: zone.id, priceMinor: 0 });
  const point = await api('/delivery/pickup-points', {
    methodId: method.id,
    translations: { az: { name: 'E2E sifariş məntəqəsi', address: 'Nizami 1', hours: '10-19' } },
  });
  const courier = await api('/delivery/methods', {
    code: 'e2e-ord-courier',
    type: 'courier',
    translations: { az: { name: 'E2E sifariş kuryeri', leadTime: '1 gün' }, en: { name: 'Ord' } },
  });
  await api('/delivery/rates', { methodId: courier.id, zoneId: zone.id, priceMinor: 0 });
  await owner.dispose();

  for (const name of ['Ordtest Əliyev', 'Ordtest Həsənov', 'Ordtest Kuryer']) {
    const byCourier = name.endsWith('Kuryer');
    const buyer = await pwRequest.newContext({
      extraHTTPHeaders: {
        origin: E2E_APP_ORIGIN,
        'x-forwarded-for': `10.78.0.${orders.length + 1}`,
      },
    });
    const app = `${E2E_APP_ORIGIN}/api/v1`;
    await send(buyer, `${app}/cart/lines`, { variantId: variant.id, quantity: 1 });
    const placed = await send<{ orderNumber: string; paymentRedirectUrl: string }>(
      buyer,
      `${app}/checkout/orders`,
      {
        contact: { name, email: 'ord@example.invalid', phone: '+994501234567' },
        deliveryMethodId: byCourier ? courier.id : method.id,
        ...(byCourier ? {} : { pickupPointId: point.id }),
        address: byCourier ? { city: 'Bakı', streetLine: 'Nizami küçəsi 1' } : { city: 'Bakı' },
        expectedTotalMinor: 2500,
        termsAccepted: true,
      },
    );
    const paymentId = placed.paymentRedirectUrl.split('/').pop()!;
    await send(buyer, `${app}/payments/sandbox/${paymentId}`, { decision: 'approve' });
    orders.push(placed.orderNumber);
    await buyer.dispose();
  }
}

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
      await page.screenshot({ path: `${SHOTS}/orders-${name}-${width}.png` });
    }
  }
  await page.setViewportSize(before);
}

const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const settledPage = (page: Page) =>
  expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.beforeAll(seed);

// Later storefront specs count the catalog, so this product leaves it again.
test.afterAll(async () => {
  if (!product) return;
  const owner = await ownerApi();
  await send(
    owner,
    `${ADMIN}/api/v1/admin/products/${product.id}/archive`,
    {},
    product.version,
  ).catch(() => undefined);
  await owner.dispose();
});

test.describe('owner', () => {
  test.use({ storageState: OWNER_STATE, viewport: { width: 1280, height: 800 } });

  test('list filters, detail, note and cancel', async ({ page }) => {
    const [first, second] = orders as [string, string];
    await page.goto(`${ADMIN}/admin/siferisler`);
    await expect(h1(page)).toHaveText('Sifarişlər');
    await settledPage(page);
    await expect(page.getByRole('link', { name: first })).toBeVisible();
    await audit(page, 'list');

    await page.getByLabel('Müştəri (ad, e-poçt və ya telefon)').fill('O');
    await page.getByRole('button', { name: 'Tətbiq et' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'ən azı 2 simvol' })).toBeVisible();
    await audit(page, 'filter-invalid');

    await page.getByLabel('Müştəri (ad, e-poçt və ya telefon)').fill('Həsənov');
    await page.getByLabel('Sifariş statusu').selectOption('confirmed');
    await page.getByRole('button', { name: 'Tətbiq et' }).click();
    await expect(page.getByRole('link', { name: second })).toBeVisible();
    await expect(page.getByRole('link', { name: first })).toHaveCount(0);
    await expect(page).toHaveURL(/customer=/);

    await page.getByLabel('Müştəri (ad, e-poçt və ya telefon)').fill('zzzz-no-match');
    await page.getByRole('button', { name: 'Tətbiq et' }).click();
    await expect(page.getByText('Filtrə uyğun sifariş yoxdur.')).toBeVisible();
    await audit(page, 'list-empty');
    await page.getByRole('button', { name: 'Təmizlə' }).click();

    await page.getByRole('link', { name: first }).focus();
    await page.keyboard.press('Enter');
    await expect(h1(page)).toHaveText(`Sifariş ${first}`);
    await settledPage(page);
    await expect(page.getByText('25,00 AZN').first()).toBeVisible();
    await audit(page, 'detail');

    // Notes are plain text: markup is shown, not rendered.
    const noteText = '<b>qeyd</b>\nikinci sətir';
    await page.getByLabel('Yeni qeyd').fill(noteText);
    await page.getByRole('button', { name: 'Qeyd əlavə et' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Qeyd əlavə edildi.' })).toBeFocused();
    await expect(page.getByText('<b>qeyd</b>', { exact: false })).toBeVisible();
    await expect(page.locator('main b')).toHaveCount(0);
    await audit(page, 'note-added');

    await page.getByRole('button', { name: 'Sifarişi ləğv et' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sifarişi ləğv et' });
    await dialog.getByRole('button', { name: 'Sifarişi ləğv et' }).click();
    await expect(dialog.getByText('Bu xana məcburidir.')).toBeVisible();
    await audit(page, 'cancel-errors');
    await dialog.getByLabel('Səbəb').fill('E2E ləğv');
    await dialog.getByRole('button', { name: 'Sifarişi ləğv et' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Sifariş ləğv edildi.' }),
    ).toBeFocused();
    await expect(page.getByRole('button', { name: 'Sifarişi ləğv et' })).toHaveCount(0);
    await expect(page.getByText('E2E ləğv').first()).toBeVisible();
    await audit(page, 'cancelled');

    await page.goto(`${ADMIN}/admin/siferisler/${randomUUID()}`);
    await expect(page.getByText('Belə sifariş yoxdur.')).toBeVisible();
    await audit(page, 'not-found');
  });

  test('load failure and loading states', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await page.route('**/api/v1/admin/orders?*', async (route) => {
      await held;
      await route.abort();
    });
    await page.goto(`${ADMIN}/admin/siferisler`);
    await expect(page.getByRole('main').locator('[class*="skeleton"]')).not.toHaveCount(0);
    await audit(page, 'loading');
    release();
    await expect(page.getByText('Məlumat yüklənmədi.')).toBeVisible();
    await audit(page, 'load-failed');
  });
});

test.describe('delivery', () => {
  test.use({ storageState: OWNER_STATE, viewport: { width: 1280, height: 800 } });

  test('steps a courier order, saves a note and shows it to the buyer', async ({
    page,
    browser,
  }) => {
    const number = orders[2]!;
    await page.goto(`${ADMIN}/admin/siferisler`);
    await settledPage(page);
    await page.getByRole('link', { name: number }).click();
    await expect(h1(page)).toHaveText(`Sifariş ${number}`);
    await settledPage(page);
    const panel = page.getByRole('group', { name: 'Çatdırılma statusu' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Çatdırıldı kimi işarələ' })).toHaveCount(0);
    await audit(page, 'delivery-panel');

    await panel.getByRole('button', { name: 'Çatdırılma hazırlığına başla' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Çatdırılma statusu: Hazırlanır.' }),
    ).toBeFocused();
    await panel.getByRole('button', { name: 'Yola çıxdı' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Çatdırılma statusu: Yoldadır.' }),
    ).toBeFocused();

    // The API decides: an age-restricted delivery without the ID check shows the 422 inline.
    await page.route('**/shipment/transitions', (route) =>
      route.fulfill({
        status: 422,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'https://api.maghara.az/problems/validation',
          title: 'Validation',
          status: 422,
          errors: [{ pointer: '/body/ageCheckConfirmed', code: 'required', message: 'x' }],
        }),
      }),
    );
    await panel.getByRole('button', { name: 'Çatdırıldı kimi işarələ' }).click();
    await expect(panel.getByRole('alert')).toHaveText('Yaş yoxlamasını təsdiqləyin.');
    await expect(panel.getByLabel('Şəxsiyyət vəsiqəsi ilə yaşı yoxladım')).toHaveCount(0);
    await audit(page, 'delivery-age-error');
    await page.unroute('**/shipment/transitions');

    await panel.getByLabel('Müştəri üçün qeyd').fill('Kuryer 15:00-a qədər gələcək');
    await expect(panel.getByText('28 / 500')).toBeVisible();
    await panel.getByRole('button', { name: 'Qeydi saxla' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Müştəri qeydi saxlanıldı.' }),
    ).toBeFocused();
    await audit(page, 'delivery-saved');

    const guest = await browser.newContext({
      extraHTTPHeaders: { 'x-forwarded-for': '10.78.9.9' },
    });
    const buyer = await guest.newPage();
    await buyer.goto(`${E2E_APP_ORIGIN}/sifaris-axtar`);
    await buyer.locator('#lookup-orderNumber').fill(number);
    await buyer.locator('#lookup-email').fill('ord@example.invalid');
    await buyer.getByRole('button', { name: 'Sifarişi tap' }).click();
    await expect(buyer.getByText('Kuryer 15:00-a qədər gələcək')).toBeVisible();
    await expect(buyer.getByText('Yoldadır').first()).toBeVisible();
    await audit(buyer, 'delivery-buyer');
    await guest.close();
  });
});

test.describe('without orders.update', () => {
  test.use({ storageState: SUPPORT_STATE, viewport: { width: 320, height: 800 } });

  test('reads but offers no actions', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/siferisler`);
    await settledPage(page);
    await page.getByRole('link', { name: orders[1]! }).click();
    await expect(h1(page)).toHaveText(`Sifariş ${orders[1]}`);
    await settledPage(page);
    for (const name of ['Sifarişi ləğv et', 'Hazırlamağa başla', 'Qeyd əlavə et']) {
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
    await audit(page, 'read-only');
  });
});
