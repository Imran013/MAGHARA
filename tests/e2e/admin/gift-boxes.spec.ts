import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN, OWNER_STATE, SUPPORT_STATE, expectNoAxeViolations } from '../helpers';
import { solidPng } from '../helpers/png';

// MG-156: curated gift boxes admin against the real admin API, 320-1440. Seeds one published component
// product, one draft component product and two packaging options, then per width: create a box, hit
// each publish reason, publish, archive. Set ADMIN_SHOTS_DIR to save a screenshot of every state
// (LES-025).
const SHOTS = process.env.ADMIN_SHOTS_DIR;
const WIDTHS = [320, 375, 768, 1024, 1440];
const ASSERT_WIDTHS = new Set([320, 768, 1024]);
const CATEGORY = 'E2E Qutu Kateqoriyası';
const PUBLISHED = { name: 'E2E Qutu Şokolad', sku: 'E2E-GB-COMP' };
const PACKAGING_ACTIVE = 'E2E Qutu Qab aktiv';
const PACKAGING_SWITCHED = 'E2E Qutu Qab dəyişən';

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/giftbox-${name}-${width}.png`, fullPage: true });
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });
}

async function check(page: Page, width: number): Promise<void> {
  if (!ASSERT_WIDTHS.has(width)) return;
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await expectNoAxeViolations(page);
}

/** Focus a control and activate it with the keyboard only. */
async function press(page: Page, target: Locator, key = 'Enter'): Promise<void> {
  await target.focus();
  await page.keyboard.press(key);
}

/** Same-origin admin API call from the signed-in page (seeding and state changes only). */
async function api(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
  ifMatch?: number,
): Promise<{ status: number; json: unknown }> {
  return page.evaluate(
    async ({ method, path, body, ifMatch }) => {
      const headers: Record<string, string> = { accept: 'application/json' };
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (ifMatch !== undefined) headers['if-match'] = `"${ifMatch}"`;
      const response = await fetch(path, {
        method,
        headers,
        credentials: 'same-origin',
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, json: await response.json().catch(() => null) };
    },
    { method, path, body, ifMatch },
  );
}

async function createPackaging(
  page: Page,
  sku: string,
  name: string,
  slots: number,
  status: 'draft' | 'active',
): Promise<void> {
  const created = await api(page, 'POST', '/api/v1/admin/packaging', {
    sku,
    capacitySlots: slots,
    priceMinor: 300,
    status,
    translations: { az: { name } },
  });
  expect(created.status).toBe(201);
}

async function setPackagingStatus(
  page: Page,
  sku: string,
  status: 'draft' | 'active',
): Promise<void> {
  const list = (await api(page, 'GET', `/api/v1/admin/packaging?q=${sku}`)).json as {
    items: { id: string; sku: string; version: number }[];
  };
  const item = list.items.find((i) => i.sku === sku);
  expect(item).toBeDefined();
  const patched = await api(
    page,
    'PATCH',
    `/api/v1/admin/packaging/${item!.id}`,
    { status },
    item!.version,
  );
  expect(patched.status).toBe(200);
}

async function createCategory(page: Page, name: string): Promise<void> {
  await page.goto(`${ADMIN}/admin/kateqoriyalar`);
  await page.getByRole('link', { name: 'Yeni kateqoriya' }).first().click();
  const form = page.locator('#category-form');
  await form.locator('#cat-az-name').fill(name);
  await form.getByRole('button', { name: 'Yadda saxla' }).click();
  await expect(page.getByText('Kateqoriya yaradıldı.')).toBeVisible();
}

async function uploadImage(page: Page, alt: string): Promise<void> {
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: solidPng() });
  const upload = page.getByRole('dialog');
  await upload.getByLabel('Alt mətn (Azərbaycanca)').fill(alt);
  await upload.getByRole('button', { name: 'Yüklə' }).click();
  await expect(upload).toBeHidden();
}

/** A standard product with one active variant; published when `publish` is set. */
async function seedProduct(
  page: Page,
  seed: { name: string; sku: string },
  publish: boolean,
): Promise<void> {
  await page.goto(`${ADMIN}/admin/mehsullar/yeni`);
  const form = page.locator('form');
  await form.locator('#prod-az-name').fill(seed.name);
  await form.getByLabel('Əsas kateqoriya').selectOption({ label: CATEGORY });
  await form.getByRole('button', { name: 'Yadda saxla' }).click();
  await expect(page).toHaveURL(/\/admin\/mehsullar\/[0-9a-f-]{36}(\?created=1)?$/);
  if (publish) {
    await uploadImage(page, 'Qutuya girən məhsul');
    await page.locator('#prod-save').click();
    await expect(page.getByText('Dəyişikliklər saxlanıldı.')).toBeVisible();
  }
  await page.getByRole('button', { name: 'Variant əlavə et' }).click();
  const variant = page.getByRole('dialog');
  await variant.getByLabel('SKU').fill(seed.sku);
  await variant.getByLabel('Qiymət (AZN)', { exact: true }).fill('9');
  await variant.getByLabel('Qiymət (AZN)', { exact: true }).press('Enter');
  await expect(variant).toBeHidden();
  if (publish) {
    await page.locator('#life-publish').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Dərc et' }).click();
    await expect(page.getByText('Məhsul dərc olundu.')).toBeVisible();
  }
}

async function addComponent(page: Page, search: string, sku: string): Promise<void> {
  await page.getByRole('button', { name: 'Məhsul əlavə et' }).click();
  const picker = page.getByRole('dialog', { name: 'Qutuya məhsul əlavə et' });
  await picker.getByLabel('Məhsul adı və ya SKU axtar').fill(search);
  await picker.getByRole('button', { name: new RegExp(search) }).click();
  await picker.getByRole('button', { name: `Əlavə et: ${sku}` }).click();
  await expect(picker.getByRole('button', { name: `Əlavə olunub: ${sku}` })).toBeDisabled();
  await picker.getByRole('button', { name: 'Hazırdır' }).click();
  await expect(picker).toBeHidden();
}

async function openPublish(page: Page): Promise<Locator> {
  await press(page, page.locator('#life-publish'));
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Dərc et' }).click();
  return dialog;
}

test.describe('gift boxes without catalog.read', () => {
  test.use({ storageState: SUPPORT_STATE, viewport: { width: 1024, height: 800 } });

  test('shows 403 content on a direct URL', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/hediyye-qutulari`);
    await expect(page.getByRole('heading', { level: 1, name: 'Giriş qadağandır' })).toBeVisible();
    await page.goto(`${ADMIN}/admin/hediyye-qutulari/yeni`);
    await expect(page.getByRole('heading', { level: 1, name: 'Giriş qadağandır' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

test.describe('gift boxes', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ storageState: OWNER_STATE, viewport: { width: 1440, height: 900 } });

  test('seed components and packaging', async ({ page }) => {
    test.setTimeout(120_000);
    await createCategory(page, CATEGORY);
    await seedProduct(page, PUBLISHED, true);
    await createPackaging(page, 'E2E-GB-PKG-A', PACKAGING_ACTIVE, 4, 'active');
    for (const width of WIDTHS) {
      await createPackaging(
        page,
        `E2E-GB-PKG-${width}`,
        `${PACKAGING_SWITCHED} ${width}`,
        4,
        'active',
      );
    }
  });

  for (const width of WIDTHS) {
    test.describe(`at ${width}px`, () => {
      test.use({ viewport: { width, height: 800 } });

      test('create, compose, publish reasons, publish, archive', async ({ page }) => {
        test.setTimeout(120_000);
        const name = `E2E Hədiyyə qutusu ${width}`;
        const sku = `E2E-GB-${width}`;
        const switched = `${PACKAGING_SWITCHED} ${width} (4 yuva)`;

        // List, empty state is not asserted (other widths may have created boxes).
        await page.goto(`${ADMIN}/admin/hediyye-qutulari`);
        await expect(
          page.getByRole('heading', { level: 1, name: 'Hədiyyə qutuları' }),
        ).toBeVisible();
        await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
        await shot(page, 'list-initial', width);
        await check(page, width);

        // The dashboard tile and the rail entry exist.
        await page.goto(`${ADMIN}/admin`);
        await expect(page.getByRole('link', { name: /Hədiyyə qutuları/ }).first()).toBeVisible();
        await page.goto(`${ADMIN}/admin/hediyye-qutulari`);

        // Empty submit shows the error summary; a link moves focus to the field.
        await page.getByRole('link', { name: 'Yeni qutu' }).first().click();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Yeni hədiyyə qutusu' }),
        ).toBeVisible();
        await page.getByRole('button', { name: 'Yadda saxla' }).click();
        await expect(page.getByRole('alert').first()).toContainText('xəta');
        await shot(page, 'create-errors', width);
        await check(page, width);
        await page.getByRole('link', { name: 'SKU boş ola bilməz.' }).click();
        await expect(page.locator('#box-sku')).toBeFocused();

        // Fill and save; the draft starts without contents.
        await page.locator('#box-az-name').fill(name);
        await page.locator('#box-sku').fill(sku);
        await page.locator('#box-price').fill('25');
        await page.locator('#box-primary').selectOption({ label: CATEGORY });
        await page.locator('#box-packaging').selectOption({ label: switched });
        await shot(page, 'create-filled', width);
        await page.getByRole('button', { name: 'Yadda saxla' }).click();
        await expect(page).toHaveURL(/\/admin\/hediyye-qutulari\/[0-9a-f-]{36}(\?created=1)?$/);
        await expect(page.getByText(/Qutu qaralama kimi yaradıldı/)).toBeVisible();
        await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
        await shot(page, 'editor-created', width);
        await check(page, width);

        // Publish reason: the packaging stopped being active and the box has no contents.
        await setPackagingStatus(page, `E2E-GB-PKG-${width}`, 'draft');
        await page.reload();
        await expect(page.locator('#box-packaging')).toContainText('aktiv deyil');
        const reasons = await openPublish(page);
        await expect(reasons.getByText('Dərc üçün çatışmayanlar:')).toBeVisible();
        await expect(reasons.getByText('Aktiv qablaşdırma seçilməlidir.')).toBeVisible();
        await expect(reasons.getByText('Qutuda ən azı bir tərkib hissəsi lazımdır.')).toBeVisible();
        await shot(page, 'publish-reasons', width);
        await check(page, width);
        // A reason links to the section that fixes it.
        await reasons.getByRole('link', { name: 'Aktiv qablaşdırma seçilməlidir.' }).click();
        await expect(reasons).toBeHidden();
        await expect(page.locator('#box-packaging')).toBeFocused();

        // Pick the active packaging and a draft component: another reason.
        await page
          .locator('#box-packaging')
          .selectOption({ label: `${PACKAGING_ACTIVE} (4 yuva)` });
        await addComponent(page, PUBLISHED.name, PUBLISHED.sku);
        const quantity = page.getByLabel(`${PUBLISHED.name} sayı`);
        await quantity.fill('0');
        await page.locator('#box-save').click();
        await expect(
          page.getByText('Say 1 ilə 100 arasında tam ədəd olmalıdır.').first(),
        ).toBeVisible();
        await shot(page, 'quantity-error', width);
        await check(page, width);
        await quantity.fill('5');
        await expect(page.getByText(/qablaşdırmada yalnız 4 yuva var/)).toBeVisible();
        await shot(page, 'components-over-capacity', width);
        await page.locator('#box-save').click();
        await expect(page.getByText('Dəyişikliklər saxlanıldı.')).toBeVisible();
        await expect(page.getByText('Satışa hazır qutu sayı')).toBeVisible();
        await check(page, width);

        // Last reason: no image yet; then upload and publish.
        const noImage = await openPublish(page);
        await expect(noImage.getByText(/Ən azı bir şəkil/).last()).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(noImage).toBeHidden();
        await uploadImage(page, 'Hədiyyə qutusu masanın üstündə');
        await page.locator('#box-save').click();
        await expect(page.getByText('Dəyişikliklər saxlanıldı.')).toBeVisible();
        await shot(page, 'media', width);

        await openPublish(page);
        await expect(page.getByText('Qutu dərc olundu.')).toBeVisible();
        await expect(page.getByRole('dialog')).toBeHidden();
        await expect(page.locator('#life-unpublish')).toBeFocused();
        await expect(page.locator('#box-az-slug')).toHaveAttribute('readonly', '');
        await shot(page, 'editor-published', width);
        await check(page, width);

        // Archive with the keyboard.
        await press(page, page.locator('#life-archive'));
        const archive = page.getByRole('dialog');
        await expect(archive).toBeVisible();
        await shot(page, 'archive-dialog', width);
        await archive.getByRole('button', { name: 'Arxivlə' }).click();
        await expect(page.getByText('Qutu arxivləndi.')).toBeVisible();
        await shot(page, 'editor-archived', width);
        await check(page, width);

        // The list shows it under the archived filter.
        await page.goto(`${ADMIN}/admin/hediyye-qutulari?status=archived`);
        await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
        await expect(page.getByRole('row').filter({ hasText: name })).toContainText('Arxivlənib');
        await shot(page, 'list-archived', width);
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        await check(page, width);
      });
    });
  }
});
