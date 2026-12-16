import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  expect,
  request as pwRequest,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../scripts/e2e/env';
import { ADMIN, OWNER_STATE, expectNoAxeViolations, ownClientIp } from './helpers';
import { solidPng } from './helpers/png';

// MG-172: guest cart, checkout and confirmation against the real API. The file sorts after the other
// storefront specs, so its catalog rows do not change what they count. Set SHOP_SHOTS_DIR to save
// screenshots of every state (LES-025).
const SHOTS = process.env['SHOP_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1440];

interface Entity {
  id: string;
  version: number;
  variants: { id: string; inventory: { itemId: string } | null }[];
  stock: { itemId: string };
}

const owner = () =>
  pwRequest.newContext({ storageState: OWNER_STATE, extraHTTPHeaders: { origin: ADMIN } });

async function api(
  ctx: APIRequestContext,
  path: string,
  body: unknown,
  version?: number,
): Promise<Entity> {
  const res = await ctx.post(`${ADMIN}/api/v1/admin${path}`, {
    data: body,
    headers: {
      'idempotency-key': randomUUID(),
      ...(version === undefined ? {} : { 'if-match': `"${version}"` }),
    },
  });
  if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
  return (await res.json()) as Entity;
}

let scarceStock = '';

const underlined = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll('a, a *, button, button *, summary')]
      .filter((el) => getComputedStyle(el).textDecorationLine.includes('underline'))
      .map((el) => el.textContent?.trim() ?? el.tagName),
  );

async function seed(): Promise<void> {
  const ctx = await owner();
  try {
    const cat = await api(ctx, '/categories', {
      status: 'published',
      translations: {
        az: { name: 'E2E Alış', slug: 'e2e-shop-kat' },
        en: { name: 'E2E Shop', slug: 'e2e-shop-cat' },
      },
    });
    const up = await ctx.post(`${ADMIN}/api/v1/admin/media`, {
      multipart: {
        file: {
          name: 'shop.png',
          mimeType: 'image/png',
          buffer: solidPng(600, 750, [100, 80, 60]),
        },
        altAz: 'E2E alış',
      },
    });
    const media = ((await up.json()) as { id: string }).id;

    const product = async (slug: string, name: string, stock: number) => {
      let p = await api(ctx, '/products', {
        translations: {
          az: { name, slug },
          en: { name: `${name} EN`, slug: `${slug}-en` },
        },
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: [media],
        boxEligible: true,
      });
      p = await api(
        ctx,
        `/products/${p.id}/variants`,
        { sku: slug.toUpperCase(), priceMinor: 2500 },
        p.version,
      );
      const variant = p.variants[p.variants.length - 1];
      const item = variant?.inventory?.itemId ?? '';
      await api(ctx, `/inventory/${item}/adjustments`, { delta: stock, reason: 'E2E' });
      await api(ctx, `/products/${p.id}/publish`, {}, p.version);
      return { variantId: variant?.id ?? '', item };
    };
    const main = await product(
      'e2e-shop-kise',
      'E2E Alış Kisəsi Çox Uzun Adlı Əl İşi Dəri Məhsul',
      40,
    );
    scarceStock = (await product('e2e-shop-son', 'E2E Son Qayış', 1)).item;

    await product('e2e-shop-tek', 'E2E Tək Kəmər', 1);
    const pack = await api(ctx, '/packaging', {
      sku: 'SHOP-PKG',
      capacitySlots: 3,
      priceMinor: 500,
      status: 'active',
      builderVisible: true,
      primaryMediaId: media,
      mediaIds: [media],
      translations: { az: { name: 'E2E Alış qutusu' }, en: { name: 'E2E Shop box' } },
    });
    await api(ctx, `/inventory/${pack.stock.itemId}/adjustments`, { delta: 50, reason: 'E2E' });

    const box = await api(ctx, '/gift-boxes', {
      sku: 'SHOP-BOX',
      priceMinor: 6000,
      packagingOptionId: pack.id,
      components: [{ variantId: main.variantId, quantity: 2 }],
      translations: {
        az: { name: 'E2E Alış Dəsti', slug: 'e2e-shop-dest' },
        en: { name: 'E2E Shop Set', slug: 'e2e-shop-set' },
      },
      categoryIds: [cat.id],
      primaryCategoryId: cat.id,
      media: [media],
    });
    await api(ctx, `/gift-boxes/${box.id}/publish`, {}, box.version);

    // The seed already has the "Bakı" zone; its rates are what the buyer is offered.
    const listed = await ctx.get(`${ADMIN}/api/v1/admin/delivery/zones`);
    const zones = (await listed.json()) as {
      items: { id: string; areas: { city: string }[] }[];
    };
    const zone = zones.items.find((z) => z.areas.some((a) => a.city === 'Bakı'));
    if (!zone) throw new Error('Bakı zone missing');
    for (const [code, type, az, en, priceMinor] of [
      ['e2e-courier', 'courier', 'E2E Kuryer', 'E2E Courier', 500],
      ['e2e-pickup', 'pickup', 'E2E Götürmə', 'E2E Pickup', 0],
    ] as const) {
      const method = await api(ctx, '/delivery/methods', {
        code,
        type,
        translations: { az: { name: az, leadTime: '1-2 gün' }, en: { name: en } },
      });
      await api(ctx, '/delivery/rates', { methodId: method.id, zoneId: zone.id, priceMinor });
      if (type === 'pickup') {
        await api(ctx, '/delivery/pickup-points', {
          methodId: method.id,
          translations: {
            az: { name: 'E2E Mərkəz', address: 'Nizami küçəsi 1', hours: '10:00-19:00' },
          },
        });
      }
    }
  } finally {
    await ctx.dispose();
  }
}

const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });

/** Overflow and screenshot at every width, axe at phone and desktop. */
async function audit(page: Page, name: string): Promise<void> {
  // The route curtain covers the page for a moment after a client navigation.
  await expect(page.locator('[data-state=closing], [data-state=opening]')).toHaveCount(0);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page), `${name} overflow at ${width}`).toBeLessThanOrEqual(0);
    expect(await underlined(page), `${name} underlines at ${width}`).toEqual([]);
    if (width === 375 || width === 1440) await expectNoAxeViolations(page);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      // A tall viewport instead of fullPage: Chrome's full-page stitching repeats tiles here.
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width, height: Math.max(height, 900) });
      await page.screenshot({ path: `${SHOTS}/shop-${name}-${width}.png` });
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

const PRODUCT = '/mehsul/e2e-shop-kise';

async function addProduct(page: Page, path = PRODUCT, label = 'Səbətə əlavə et'): Promise<void> {
  await page.goto(path, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: label }).click();
  await expect(page.getByText(/Səbətə əlavə olundu|Added to your cart/)).toBeVisible();
}

async function fillContact(page: Page, next: string): Promise<void> {
  await page.getByLabel(/^(Ad və soyad|Full name)$/).fill('Əli Məmmədov');
  await page.getByLabel(/^(E-poçt|Email)$/).fill('eli@example.invalid');
  await page.getByLabel(/^(Telefon|Phone)$/).fill('+994 50 123 45 67');
  await page.getByRole('button', { name: next, exact: true }).click();
}

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.use({ baseURL: E2E_APP_ORIGIN, viewport: { width: 1280, height: 900 } });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  await seed();
});

test.beforeEach(async ({ page }) => ownClientIp(page));

test('az: add product, gift box and custom box, edit the cart, order by courier', async ({
  page,
}) => {
  await page.goto('/sebet');
  await expect(page.getByRole('heading', { level: 1, name: 'Səbətiniz boşdur' })).toBeVisible();
  await audit(page, 'cart-empty');

  await addProduct(page);
  await expect(page.getByRole('link', { name: 'Səbət, 1 məhsul' })).toBeVisible();
  await audit(page, 'product-added');

  await addProduct(page, '/hediyye-qutulari/e2e-shop-dest');
  await audit(page, 'giftbox-added');

  await page.goto('/oz-qutunu-yarat', { waitUntil: 'networkidle' });
  await page.getByRole('radio', { name: /E2E Alış qutusu/ }).check();
  const next = page.getByRole('button', { name: 'Davam et', exact: true });
  await next.click();
  await page.getByRole('tab', { name: 'E2E Alış' }).click();
  await page.getByRole('button', { name: /^Qutuya əlavə et: E2E Alış Kisəsi/ }).click();
  await next.click();
  await page.getByLabel('Hədiyyə mesajı (könüllü)').fill('Ad günün mübarək!');
  await next.click();
  await audit(page, 'builder-review');
  await page.getByRole('button', { name: 'Səbətə əlavə et' }).press('Enter');

  await expect(page).toHaveURL(`${E2E_APP_ORIGIN}/sebet`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('(3 məhsul)');
  await page.getByText('Tərkibi').click();

  const increase = page.getByRole('button', { name: /^Say artır: E2E Alış Kisəsi/ });
  await increase.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('(4 məhsul)');
  await expect(page.getByRole('link', { name: 'Səbət, 4 məhsul' })).toBeVisible();
  await audit(page, 'cart-full');

  await page.getByRole('button', { name: 'Sil: E2E Alış Dəsti' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('(3 məhsul)');

  await page.getByRole('link', { name: 'Sifarişi rəsmiləşdir' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Əlaqə' })).toBeVisible();

  await page.getByRole('button', { name: 'Davam et', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'düzəldin' })).toBeVisible();
  await expect(page.getByLabel('Ad və soyad')).toBeFocused();
  await audit(page, 'checkout-contact-errors');
  await fillContact(page, 'Davam et');

  await expect(page.getByRole('heading', { level: 2, name: 'Çatdırılma' })).toBeFocused();
  await page.getByLabel('Şəhər').fill('Xankəndi');
  await page.getByRole('button', { name: 'Çatdırılma üsullarını göstər' }).click();
  await expect(page.getByText(/çatdırılma üsulu yoxdur/)).toBeVisible();
  await audit(page, 'checkout-no-methods');

  await page.getByLabel('Şəhər').fill('Bakı');
  await page.getByRole('button', { name: 'Çatdırılma üsullarını göstər' }).click();
  await page.getByRole('radio', { name: /E2E Kuryer/ }).check();
  await page.getByRole('button', { name: 'Davam et', exact: true }).click();
  await expect(page.getByLabel('Küçə və ev ünvanı')).toBeFocused();
  await page.getByLabel('Küçə və ev ünvanı').fill('Nizami küçəsi 10');
  await audit(page, 'checkout-delivery');
  await page.getByRole('button', { name: 'Davam et', exact: true }).click();

  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  await expect(page.getByLabel(/razıyam/)).toBeFocused();
  await audit(page, 'checkout-review-errors');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 2, name: 'Çatdırılma' })).toBeVisible();
  await expect(page.getByLabel('Küçə və ev ünvanı')).toHaveValue('Nizami küçəsi 10');
  await page.goForward();

  await page.getByLabel(/razıyam/).check();
  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  await expect(page).toHaveURL(/\/odenis\/sandbox\//);
  await expect(page.getByText('TEST ÖDƏNİŞ — pul çıxılmır')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Təsdiq et' })).toBeVisible();
  await audit(page, 'sandbox');
  await page.getByRole('button', { name: 'Təsdiq et' }).press('Enter');
  await expect(page).toHaveURL(/\/sifaris\/tesdiq\/[A-Z]+-\d{4}-\d{6}$/);
  await expect(title(page, 'Sifarişiniz qəbul edildi')).toBeFocused();
  await expect(page.getByRole('banner').getByRole('link', { name: /^Səbət/ })).toHaveAccessibleName(
    'Səbət',
  );
  await audit(page, 'paid');
});

test('en: order with pickup', async ({ page }) => {
  await addProduct(page, '/en/product/e2e-shop-kise-en', 'Add to cart');
  await page.getByRole('link', { name: 'View cart' }).click();
  await expect(page).toHaveURL(`${E2E_APP_ORIGIN}/en/cart`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('(1 item)');
  await audit(page, 'en-cart');

  await page.getByRole('link', { name: 'Check out' }).click();
  await expect(page).toHaveURL(/\/en\/checkout/);
  await fillContact(page, 'Continue');
  await page.getByLabel('City').fill('Bakı');
  await page.getByRole('button', { name: 'Show delivery options' }).click();
  await page.getByRole('radio', { name: /E2E Pickup/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('radio', { name: /E2E Mərkəz/ })).toBeFocused();
  await page.getByRole('radio', { name: /E2E Mərkəz/ }).check();
  await audit(page, 'en-pickup');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel(/I accept/).check();
  await audit(page, 'en-review');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/en\/odenis\/sandbox\//);
  await expect(page.getByText('TEST PAYMENT — no money is taken')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
  await audit(page, 'en-sandbox');
  await page.getByRole('button', { name: 'Decline' }).click();
  await expect(page).toHaveURL(/\/en\/checkout\/confirmation\//);
  await expect(title(page, 'Payment failed')).toBeFocused();
  await audit(page, 'en-failed');
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(title(page, 'Your order is confirmed')).toBeFocused();
  await audit(page, 'en-paid');
});

test('409 and 422 answers, stock problems and load failures are explained', async ({ page }) => {
  await addProduct(page, '/mehsul/e2e-shop-son');
  await page.goto('/sifaris', { waitUntil: 'networkidle' });
  await fillContact(page, 'Davam et');
  await page.getByLabel('Şəhər').fill('Bakı');
  await page.getByRole('button', { name: 'Çatdırılma üsullarını göstər' }).click();
  await page.getByRole('radio', { name: /E2E Kuryer/ }).check();
  await page.getByLabel('Küçə və ev ünvanı').fill('Nizami küçəsi 10');
  await page.getByRole('button', { name: 'Davam et', exact: true }).click();
  await page.getByLabel(/razıyam/).check();

  // 422 from the server sends the buyer to the step of the field.
  await page.route('**/api/v1/checkout/orders', (route) =>
    route.fulfill({
      status: 422,
      contentType: 'application/problem+json',
      body: JSON.stringify({ errors: [{ pointer: '/body/contact/phone', code: 'invalid' }] }),
    }),
  );
  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  await expect(page.getByLabel('Telefon')).toBeFocused();
  await expect(page.getByLabel('Telefon')).toHaveAttribute('aria-invalid', 'true');
  await page.unroute('**/api/v1/checkout/orders');
  await page.getByRole('button', { name: 'Davam et', exact: true }).click();
  await page.getByRole('button', { name: 'Davam et', exact: true }).click();

  // Real 409: the last unit disappears before the order is placed.
  const ctx = await owner();
  await api(ctx, `/inventory/${scarceStock}/adjustments`, { delta: -1, reason: 'E2E satıldı' });
  await ctx.dispose();
  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'stokda' }).first()).toBeVisible();
  await audit(page, 'checkout-out-of-stock');

  await page.goto('/sebet');
  await expect(page.getByText('Bu məhsul stokda qalmayıb.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sifarişi rəsmiləşdir' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await audit(page, 'cart-issue');

  await page.route('**/api/v1/cart?**', (route) => route.abort());
  await page.goto('/sebet');
  await expect(page.getByRole('alert').filter({ hasText: 'alınmadı' })).toBeVisible();
  await audit(page, 'cart-load-failed');
  await page.unroute('**/api/v1/cart?**');
  await page.getByRole('button', { name: 'Yenidən cəhd et' }).click();
  await expect(page.getByText('Bu məhsul stokda qalmayıb.')).toBeVisible();

  await page.goto('/sifaris/tesdiq/MG-2000-000001');
  await expect(page.getByRole('heading', { level: 1, name: 'Sifariş tapılmadı' })).toBeVisible();
  await audit(page, 'confirmation-missing');
});

/** Fills the az checkout with courier delivery and stops on the review step. */
async function toReview(page: Page): Promise<void> {
  await page.goto('/sifaris', { waitUntil: 'networkidle' });
  await fillContact(page, 'Davam et');
  await page.getByLabel('Şəhər').fill('Bakı');
  await page.getByRole('button', { name: 'Çatdırılma üsullarını göstər' }).click();
  await page.getByRole('radio', { name: /E2E Kuryer/ }).check();
  await page.getByLabel('Küçə və ev ünvanı').fill('Nizami küçəsi 10');
  await page.getByRole('button', { name: 'Davam et', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sifariş ver' })).toBeVisible();
}

test('age-restricted cart needs the attestation and sends it', async ({ page }) => {
  await addProduct(page);
  // Restricted sales have a global switch with no admin API, so the flag is set on the cart answer
  // and the order is stopped in the browser. The server rule has its own integration tests.
  await page.route('**/api/v1/cart?**', async (route) => {
    const res = await route.fetch();
    const cart = (await res.json()) as { lines: { ageRestricted: boolean }[] };
    for (const line of cart.lines) line.ageRestricted = true;
    await route.fulfill({ response: res, json: cart });
  });
  const bodies: unknown[] = [];
  await page.route('**/api/v1/checkout/orders', (route) => {
    bodies.push(route.request().postDataJSON());
    return route.fulfill({
      status: 422,
      contentType: 'application/problem+json',
      body: JSON.stringify({ type: 'https://x/age-attestation-required' }),
    });
  });
  await toReview(page);
  await page.getByLabel(/razıyam/).check();
  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  const age = page.getByLabel(/18 yaşımın/);
  await expect(age).toBeFocused();
  await expect(age).toHaveAttribute('aria-invalid', 'true');
  expect(bodies).toHaveLength(0);
  await audit(page, 'checkout-age');
  await age.check();
  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0]).toMatchObject({ ageAttestation: { confirmed: true } });
});

test('real 409 cart-changed, then a lost response is retried with the same key', async ({
  page,
}) => {
  await addProduct(page);
  await toReview(page);
  await page.getByLabel(/razıyam/).check();

  // Another tab changes the quantity: the total the buyer saw is stale.
  const status = await page.evaluate(async () => {
    const cart = (await (await fetch('/api/v1/cart?locale=az')).json()) as {
      lines: { id: string }[];
    };
    const res = await fetch(`/api/v1/cart/lines/${cart.lines[0]?.id}?locale=az`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ quantity: 2 }),
    });
    return res.status;
  });
  expect(status).toBe(200);
  const keys: string[] = [];
  let lose = false;
  await page.route('**/api/v1/checkout/orders', async (route) => {
    keys.push(route.request().headers()['idempotency-key'] ?? '');
    if (!lose) return route.continue();
    lose = false;
    // The server places the order; the browser never hears about it.
    expect((await route.fetch()).status()).toBe(201);
    await route.abort();
  });
  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'dəyişib' })).toBeVisible();
  await expect(page.getByText(/E2E Alış Kisəsi.*× 2/)).toBeVisible();
  await audit(page, 'checkout-cart-changed');

  lose = true;
  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Sorğu alınmadı' })).toBeVisible();
  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  await expect(page).toHaveURL(/\/odenis\/sandbox\//);
  expect(keys).toHaveLength(3);
  expect(keys[2]).toBe(keys[1]);
  expect(keys[1]).not.toBe(keys[0]);
});

test('adding more than the stock does not claim that none is left', async ({ page }) => {
  await addProduct(page, '/mehsul/e2e-shop-tek');
  await page.getByRole('button', { name: 'Səbətə əlavə et' }).click();
  const note = page.getByRole('status').filter({ hasText: 'Stokda' });
  await expect(note).toBeVisible();
  await expect(note).not.toContainText('qalıq: 0', { timeout: 1000 });
});

/** Places an order and stops on the sandbox payment page. */
async function toSandbox(page: Page): Promise<void> {
  await addProduct(page);
  await toReview(page);
  await page.getByLabel(/razıyam/).check();
  await page.getByRole('button', { name: 'Sifariş ver' }).click();
  await expect(page.getByRole('button', { name: 'Təsdiq et' })).toBeVisible();
}

test('decline, a failed retry call, retry, cancel; the cart stays until payment', async ({
  page,
}) => {
  await toSandbox(page);
  await page.getByRole('button', { name: 'Rədd et' }).click();
  await expect(title(page, 'Ödəniş alınmadı')).toBeFocused();
  // The server keeps the cart until payment (api-contracts.md §5.7).
  await expect(page.getByRole('banner').getByRole('link', { name: /^Səbət/ })).toHaveAccessibleName(
    /^Səbət.*1/,
  );
  await audit(page, 'failed');

  const keys: string[] = [];
  await page.route('**/api/v1/orders/*/payments', (route) => {
    keys.push(route.request().headers()['idempotency-key'] ?? '');
    return keys.length > 1 ? route.continue() : route.fulfill({ status: 503, body: '{}' });
  });
  const again = page.getByRole('button', { name: 'Yenidən cəhd et' });
  await again.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'başladıla bilmədi' })).toBeVisible();
  await audit(page, 'retry-error');
  await again.press('Enter');
  await expect(page).toHaveURL(/\/odenis\/sandbox\//);
  expect(keys[1]).toBe(keys[0]);

  await page.getByRole('button', { name: 'Ləğv et' }).click();
  await expect(title(page, 'Ödəniş ləğv edildi')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Ödənişə qayıt' })).toBeVisible();
  await audit(page, 'cancelled');
});

test('timeout stays pending; other states; sandbox loading, error and not found', async ({
  page,
}) => {
  await toSandbox(page);
  const paymentUrl = page.url();
  await page.route('**/api/v1/payments/sandbox/*', (route) => route.abort());
  await page.goto(paymentUrl);
  await expect(page.getByRole('alert').filter({ hasText: 'alınmadı' })).toBeVisible();
  await audit(page, 'sandbox-load-failed');
  await page.unroute('**/api/v1/payments/sandbox/*');
  await page.getByRole('button', { name: 'Yenidən cəhd et' }).click();
  await page.getByRole('button', { name: 'Cavabsız saxla' }).click();
  await expect(title(page, 'Ödəniş təsdiqi gözlənilir')).toBeFocused();
  await audit(page, 'pending');
  const number = page.url().split('/').pop() ?? '';

  // States the sandbox cannot produce on demand are set on the status answer.
  for (const [name, patch, heading] of [
    ['expired', { status: 'expired' }, 'Sifarişin müddəti bitib'],
    ['unstarted', { paymentStatus: 'initiated' }, 'Ödəniş başlanmayıb'],
    ['review', { paymentStatus: 'failed_verification' }, 'Ödəniş yoxlanılır'],
    ['order-cancelled', { status: 'cancelled' }, 'Sifariş ləğv edilib'],
  ] as const) {
    await page.route('**/api/v1/orders/*/status', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), ...patch } });
    });
    await page.goto(`/sifaris/tesdiq/${number}`);
    await expect(title(page, heading)).toBeFocused();
    await audit(page, name);
    await page.unroute('**/api/v1/orders/*/status');
  }

  await page.route('**/api/v1/orders/*/status', () => {});
  await page.goto(`/sifaris/tesdiq/${number}`);
  await expect(page.getByRole('status').filter({ hasText: 'yüklənir' })).toBeAttached();
  await audit(page, 'status-loading');
  await page.unroute('**/api/v1/orders/*/status');

  await page.goto('/odenis/sandbox/00000000-0000-4000-8000-000000000000');
  await expect(title(page, 'Ödəniş tapılmadı')).toBeVisible();
  await audit(page, 'sandbox-missing');
});
