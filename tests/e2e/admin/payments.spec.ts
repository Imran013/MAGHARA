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
import {
  ADMIN,
  OWNER_STATE,
  SUPPORT_STATE,
  expectNoAxeViolations,
  signIn,
  state,
  totpNow,
} from '../helpers';
import { solidPng } from '../helpers/png';

// MG-184: admin payments against the real API and the sandbox provider. Orders are placed through
// the storefront API. Set ADMIN_SHOTS_DIR to save screenshots of every state (LES-025).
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

/** A published product, a pickup method, one paid and one declined order. */
async function seed(): Promise<void> {
  const owner = await ownerApi();
  const api = <T = Entity>(path: string, data: unknown, version?: number) =>
    send<T>(owner, `${ADMIN}/api/v1/admin${path}`, data, version);
  const cat = await api('/categories', {
    status: 'published',
    translations: {
      az: { name: 'E2E Ödəniş', slug: 'e2e-pay-kat' },
      en: { name: 'E2E Pay', slug: 'e2e-pay-cat' },
    },
  });
  const up = await owner.post(`${ADMIN}/api/v1/admin/media`, {
    multipart: {
      file: { name: 'pay.png', mimeType: 'image/png', buffer: solidPng(600, 750, [90, 70, 50]) },
      altAz: 'E2E ödəniş',
    },
  });
  const media = ((await up.json()) as { id: string }).id;
  let p = await api('/products', {
    translations: {
      az: { name: 'E2E Ödəniş məhsulu', slug: 'e2e-pay-mehsul' },
      en: { name: 'E2E Pay product', slug: 'e2e-pay-product' },
    },
    categoryIds: [cat.id],
    primaryCategoryId: cat.id,
    media: [media],
  });
  p = await api(`/products/${p.id}/variants`, { sku: 'E2E-PAY', priceMinor: 2500 }, p.version);
  const variant = p.variants[0]!;
  await api(`/inventory/${variant.inventory.itemId}/adjustments`, { delta: 20, reason: 'E2E' });
  product = await api(`/products/${p.id}/publish`, {}, p.version);

  const method = await api('/delivery/methods', {
    code: 'e2e-pay-pickup',
    type: 'pickup',
    translations: { az: { name: 'E2E ödəniş götürməsi', leadTime: '1 gün' }, en: { name: 'Pay' } },
  });
  const zones = (await (await owner.get(`${ADMIN}/api/v1/admin/delivery/zones`)).json()) as {
    items: { id: string; areas: { city: string }[] }[];
  };
  const zone = zones.items.find((z) => z.areas.some((a) => a.city === 'Bakı'))!;
  await api('/delivery/rates', { methodId: method.id, zoneId: zone.id, priceMinor: 0 });
  const point = await api('/delivery/pickup-points', {
    methodId: method.id,
    translations: { az: { name: 'E2E ödəniş məntəqəsi', address: 'Nizami 1', hours: '10-19' } },
  });
  await owner.dispose();

  for (const decision of ['approve', 'decline']) {
    const buyer = await pwRequest.newContext({
      extraHTTPHeaders: {
        origin: E2E_APP_ORIGIN,
        'x-forwarded-for': `10.77.0.${orders.length + 1}`,
      },
    });
    const app = `${E2E_APP_ORIGIN}/api/v1`;
    await send(buyer, `${app}/cart/lines`, { variantId: variant.id, quantity: 1 });
    const placed = await send<{ orderNumber: string; paymentRedirectUrl: string }>(
      buyer,
      `${app}/checkout/orders`,
      {
        contact: { name: 'Əli Məmmədov', email: 'eli@example.invalid', phone: '+994501234567' },
        deliveryMethodId: method.id,
        pickupPointId: point.id,
        address: { city: 'Bakı' },
        expectedTotalMinor: 2500,
        termsAccepted: true,
      },
    );
    const paymentId = placed.paymentRedirectUrl.split('/').pop()!;
    await send(buyer, `${app}/payments/sandbox/${paymentId}`, { decision });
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
      await page.screenshot({ path: `${SHOTS}/payments-${name}-${width}.png` });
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
  test.use({ viewport: { width: 1280, height: 800 } });

  test('list, filters, open, refund with step-up, reconcile', async ({ page }) => {
    const [paid, declined] = orders as [string, string];
    // A fresh sign-in: the shared state's step-up window may still be open or long expired.
    await signIn(page, state().signer);
    await page.goto(`${ADMIN}/admin/odenisler`);
    await expect(h1(page)).toHaveText('Ödənişlər');
    await settledPage(page);
    await expect(page.getByRole('link', { name: paid })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ödənişlər' }).first()).toBeAttached();
    await audit(page, 'list');

    await page.getByLabel('Sifariş nömrəsi (tam)').fill('12');
    await page.getByRole('button', { name: 'Tətbiq et' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Nömrəni tam' })).toBeVisible();
    await audit(page, 'filter-invalid');
    await page.getByLabel('Sifariş nömrəsi (tam)').fill('');
    await page.getByLabel('Ödəniş statusu').selectOption('refunded');
    await page.getByRole('button', { name: 'Tətbiq et' }).click();
    await expect(page.getByText('Filtrə uyğun ödəniş yoxdur.')).toBeVisible();
    await audit(page, 'list-empty');
    await page.getByLabel('Ödəniş statusu').selectOption('failed');
    await page.getByRole('button', { name: 'Tətbiq et' }).click();
    await expect(page.getByRole('link', { name: declined })).toBeVisible();
    await expect(page.getByRole('link', { name: paid })).toHaveCount(0);
    await page.getByRole('button', { name: 'Təmizlə' }).click();

    await page.getByRole('link', { name: paid }).focus();
    await page.keyboard.press('Enter');
    await expect(h1(page)).toHaveText(`Sifariş ${paid}`);
    await settledPage(page);
    await expect(page.getByText('25,00 AZN').first()).toBeVisible();
    await audit(page, 'detail');

    const dialog = page.getByRole('dialog', { name: 'Pulun qaytarılması' });
    await page.getByRole('button', { name: 'Pulu qaytar' }).click();
    await dialog.getByLabel('Məbləğ (AZN)').fill('30');
    await dialog.getByRole('button', { name: 'Qaytar', exact: true }).click();
    await expect(dialog.getByText('Məbləğ qalıqdan çoxdur.')).toBeVisible();
    await expect(dialog.getByText('Səbəbi yazın.')).toBeVisible();
    await audit(page, 'refund-errors');
    await dialog.getByLabel('Məbləğ (AZN)').fill('10,00');
    await dialog.getByLabel('Səbəb').fill('E2E qaytarma');

    // The sandbox session is not yet stepped up only if the server says so; answer it that way once.
    const keys: (string | undefined)[] = [];
    await page.route('**/api/v1/admin/payments/*/refunds', async (route) => {
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length > 1) return route.continue();
      await route.fulfill({
        status: 401,
        contentType: 'application/problem+json',
        body: JSON.stringify({ type: 'https://x/problems/two-factor-required' }),
      });
    });
    await dialog.getByRole('button', { name: 'Qaytar', exact: true }).click();
    const stepUp = page.getByRole('dialog', { name: 'İki addımlı doğrulama' });
    await expect(stepUp).toBeVisible();
    await audit(page, 'step-up');
    // Next step: the sign-in already used the current one.
    await stepUp.getByLabel('Doğrulama kodu').fill(totpNow(state().signer, 1));
    await stepUp.getByRole('button', { name: 'Təsdiq et' }).click();
    const note = page.getByRole('status').filter({ hasText: '10,00 AZN qaytarıldı.' });
    await expect(note).toBeFocused();
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    await page.unroute('**/api/v1/admin/payments/*/refunds');
    await expect(page.getByText('Qismən qaytarılıb', { exact: true })).toBeVisible();
    await audit(page, 'refunded-part');

    await page.getByRole('button', { name: 'Statusu yoxla' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'yoxlanıldı' })).toBeVisible();
    await audit(page, 'reconciled');

    // Escape closes the dialog and returns focus to its opener.
    await page.getByRole('button', { name: 'Pulu qaytar' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Pulu qaytar' })).toBeFocused();
  });
});

test.describe('owner, mocked states', () => {
  test.use({ storageState: OWNER_STATE, viewport: { width: 1280, height: 800 } });

  test('pending refund, resolve and load failures (states the sandbox cannot produce)', async ({
    page,
  }) => {
    const [paid] = orders as [string];
    let status = 'paid';
    let pending = false;
    const keys: (string | undefined)[] = [];
    const money = (amountMinor: number) => ({ amountMinor, currency: 'AZN' });
    const refund = () => ({
      id: 'r1',
      amount: money(500),
      reason: 'Gözləyən qaytarma '.repeat(12).trim(),
      mode: 'provider',
      status: 'pending',
      staffUserId: 's',
      createdAt: new Date().toISOString(),
      completedAt: null,
    });
    await page.route('**/api/v1/admin/orders/*/payments', async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { items: Record<string, unknown>[] };
      body.items[0] = { ...body.items[0], status, refunds: pending ? [refund()] : [] };
      body.items[0]!['refunded'] = money(pending ? 500 : 0);
      await route.fulfill({ response: res, json: body });
    });
    await page.route('**/api/v1/admin/payments/*/refunds', async (route) => {
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) return route.abort();
      pending = true;
      await route.fulfill({ status: 201, json: refund() });
    });
    await page.goto(`${ADMIN}/admin/odenisler/${paid}`);
    await settledPage(page);
    await page.getByRole('button', { name: 'Pulu qaytar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Pulun qaytarılması' });
    await dialog.getByLabel('Məbləğ (AZN)').fill('5');
    await dialog.getByLabel('Səbəb').fill('Gözləyən');
    const submit = dialog.getByRole('button', { name: 'Qaytar', exact: true });
    await submit.click();
    await expect(dialog.getByText('Serverlə əlaqə qurula bilmədi.')).toBeVisible();
    await audit(page, 'refund-network');
    await submit.click();
    await expect(page.getByRole('status').filter({ hasText: 'təsdiqlənməyib' })).toBeFocused();
    await expect(page.getByText('Təsdiqlənməyib', { exact: true })).toBeVisible();
    await audit(page, 'refund-pending');
    // Answered, so the key is spent: an identical new refund gets its own.
    await page.getByRole('button', { name: 'Pulu qaytar' }).click();
    await dialog.getByLabel('Məbləğ (AZN)').fill('5');
    await dialog.getByLabel('Səbəb').fill('Gözləyən');
    await submit.click();
    await expect.poll(() => keys.length).toBe(3);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
    await expect(dialog).toBeHidden();

    // A reload loses the screen's memory; the pending refund can still be asked again by its id.
    await page.reload();
    await settledPage(page);
    const asked: string[] = [];
    await page.route('**/api/v1/admin/payments/*/refunds/*/reask', async (route) => {
      asked.push(new URL(route.request().url()).pathname);
      pending = false;
      await route.fulfill({ status: 200, json: { ...refund(), status: 'succeeded' } });
    });
    await page.getByRole('button', { name: 'Provayderdən yenidən soruş' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: '5,00 AZN qaytarıldı.' }),
    ).toBeFocused();
    expect(asked).toEqual([expect.stringMatching(/\/refunds\/r1\/reask$/)]);
    expect(keys).toHaveLength(3);

    status = 'failed_verification';
    pending = false;
    await page.reload();
    await settledPage(page);
    await page.getByRole('button', { name: 'Yoxlamanı həll et' }).click();
    const resolve = page.getByRole('dialog', { name: 'Uğursuz yoxlamanın həlli' });
    await resolve.getByRole('button', { name: 'Təsdiq et' }).click();
    await expect(resolve.getByText('Nəticəni seçin.', { exact: true })).toBeVisible();
    await audit(page, 'resolve-errors');
    await resolve.getByLabel('Nəticə').selectOption('failed');
    await resolve.getByLabel('Səbəb').fill('Provayderdə yoxlanıldı');
    await resolve.getByRole('button', { name: 'Təsdiq et' }).click();
    // The real payment is not in failed_verification: the server refuses.
    await expect(resolve.getByText(/vəziyyəti bu əməliyyata imkan vermir/)).toBeVisible();
    await audit(page, 'resolve-refused');
    await page.keyboard.press('Escape');

    await page.unroute('**/api/v1/admin/orders/*/payments');
    await page.route('**/api/v1/admin/orders/*/payments', (route) => route.abort());
    await page.reload();
    await expect(page.getByText('Məlumat yüklənmədi.')).toBeVisible();
    await audit(page, 'load-failed');
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await page.route('**/api/v1/admin/payments?*', async (route) => {
      await held;
      await route.continue();
    });
    await page.reload();
    await expect(page.getByRole('main').locator('[class*="skeleton"]')).not.toHaveCount(0);
    await audit(page, 'loading');
    release();

    await page.goto(`${ADMIN}/admin/odenisler/MG-2000-000001`);
    await expect(page.getByText('Bu sifariş üçün ödəniş tapılmadı.')).toBeVisible();
    await audit(page, 'not-found');
  });
});

test.describe('without payments.refund', () => {
  test.use({ storageState: SUPPORT_STATE, viewport: { width: 320, height: 800 } });

  test('reads but offers no actions', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/odenisler/${orders[0]}`);
    await settledPage(page);
    await expect(page.getByRole('heading', { level: 2, name: 'Cəhd 1' })).toBeVisible();
    for (const name of ['Pulu qaytar', 'Statusu yoxla', 'Yoxlamanı həll et']) {
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
    await audit(page, 'read-only');
  });
});
