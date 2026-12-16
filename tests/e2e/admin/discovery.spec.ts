import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';
import { ADMIN, OWNER_STATE, SUPPORT_STATE, expectNoAxeViolations } from '../helpers';

// MG-162: gift discovery admin screen against the real admin and public APIs. Set ADMIN_SHOTS_DIR to
// save screenshots of every state for visual review (LES-025).
const SHOTS = process.env.ADMIN_SHOTS_DIR;
const WIDTHS = [320, 375, 768, 1024, 1440];
const URL = `${ADMIN}/admin/hediyye-tap`;

async function check(page: Page, name: string, width: number): Promise<void> {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/discovery-${name}-${width}.png`, fullPage: true });
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expectNoAxeViolations(page);
}

async function addPriceOption(page: Page, n: number, label: string, min: string, max: string) {
  await page.getByRole('button', { name: 'Seçim əlavə et' }).click();
  const option = page.getByRole('group', { name: `Seçim ${n}`, exact: true });
  await option.getByLabel('Ad', { exact: true }).fill(label);
  await option.getByLabel('Minimum (AZN)').fill(min);
  await option.getByLabel('Maksimum (AZN)').fill(max);
}

test.describe('gift discovery without catalog.read', () => {
  test.use({ storageState: SUPPORT_STATE, viewport: { width: 1024, height: 800 } });

  test('shows 403 content on a direct URL', async ({ page }) => {
    await page.goto(URL);
    await expect(page.getByRole('heading', { level: 1, name: 'Giriş qadağandır' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

for (const width of WIDTHS) {
  test.describe(`gift discovery at ${width}px`, () => {
    test.use({ storageState: OWNER_STATE, viewport: { width, height: 800 } });

    test('create, edit, reorder, activate and delete', async ({ page }) => {
      const phone = width < 768;
      const flowName = `E2E axın ${width}`;
      // Phones are read-only, so the flow is built on a desktop viewport and then viewed.
      if (phone) await page.setViewportSize({ width: 1024, height: 800 });
      await page.goto(URL);
      await expect(page.getByRole('heading', { level: 1, name: 'Hədiyyə tapma' })).toBeVisible();
      await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);

      await page.getByRole('button', { name: 'Yeni axın' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(dialog.getByText('Bu xana boş ola bilməz.')).toBeVisible();
      await dialog.getByLabel('Axının adı').fill(flowName);
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Axın yaradıldı.')).toBeVisible();
      await expect(page.getByText('Bu axında hələ addım yoxdur.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Aktivləşdir' })).toBeDisabled();
      if (!phone) await check(page, 'flow-empty', width);

      // Empty submit, then a valid price step.
      await page.getByRole('button', { name: 'Yeni addım' }).click();
      await page.getByLabel('Addımın növü').selectOption('price_band');
      await page.getByRole('button', { name: 'Seçim əlavə et' }).click();
      await page.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByRole('alert').filter({ hasText: 'xəta var' })).toBeVisible();
      if (!phone) await check(page, 'step-errors', width);
      await page.getByRole('button', { name: 'Seçim 1: çıxar' }).click();
      await page.getByLabel('Sual', { exact: true }).fill('Büdcəniz?');
      await addPriceOption(page, 1, 'Ucuz', '', '20');
      await addPriceOption(page, 2, 'Baha', '900000', '');
      await page.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Addım yadda saxlanıldı.')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Addımı redaktə et' })).toBeFocused();
      await expect(page.getByText('0 məhsul').first()).toBeVisible();

      // Option order: keyboard shortcut, then save and keep it.
      await page.getByRole('button', { name: 'Seçim 2: yuxarı' }).press('Enter');
      await page.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(
        page.getByRole('group', { name: 'Seçim 1', exact: true }).getByLabel('Ad', { exact: true }),
      ).toHaveValue('Baha');
      await expect(page.getByRole('heading', { name: 'Addımı redaktə et' })).toBeFocused();
      if (!phone) await check(page, 'step-saved', width);

      // Leaving with unsaved input asks first.
      await page.getByLabel('Sual', { exact: true }).fill('Dəyişdi');
      await page.getByRole('button', { name: 'Yeni addım' }).click();
      const unsaved = page.getByRole('dialog', { name: 'Yadda saxlanmamış dəyişikliklər var' });
      await expect(unsaved.getByRole('button', { name: 'Qal' })).toBeFocused();
      await unsaved.getByRole('button', { name: 'Ataraq çıx' }).click();

      // Second step, then reorder the steps.
      await expect(page.getByRole('heading', { name: 'Yeni addım' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Addımı sil' })).toHaveCount(0);
      await page.getByLabel('Addımın növü').selectOption('price_band');
      await page.getByLabel('Sual', { exact: true }).fill('İkinci sual');
      await addPriceOption(page, 1, 'Az', '', '50');
      await addPriceOption(page, 2, 'Çox', '50', '');
      await page.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Addım yadda saxlanıldı.')).toBeVisible();
      await page.getByRole('button', { name: 'İkinci sual: yuxarı' }).click();
      await expect(page.getByText('Sıralama dəyişdirildi')).toBeVisible();
      if (!phone) await check(page, 'order-staged', width);
      await page.getByRole('button', { name: 'Sıranı saxla' }).click();
      await expect(page.getByText('Sıralama yadda saxlanıldı.')).toBeVisible();

      // A change made elsewhere: the stale save shows the conflict and can be applied.
      const flowId = new globalThis.URL(page.url()).searchParams.get('flow') ?? '';
      await page.evaluate(async (id) => {
        const base = `/api/v1/admin/discovery-flows/${id}`;
        const flow = await (await fetch(base)).json();
        await fetch(base, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', 'if-match': `"${flow.version}"` },
          body: JSON.stringify({ name: flow.name }),
        });
      }, flowId);
      await page.getByLabel('Sual', { exact: true }).fill('İkinci sual?');
      await page.getByRole('button', { name: 'Yadda saxla', exact: true }).click();
      await expect(page.getByText('Axın başqa istifadəçi tərəfindən')).toBeVisible();
      await expect(page.getByLabel('Sual', { exact: true })).toHaveValue('İkinci sual?');
      if (!phone) await check(page, 'conflict', width);
      await page.getByRole('button', { name: 'Dəyişikliklərimi tətbiq et' }).click();
      await expect(page.getByText('Addım yadda saxlanıldı.')).toBeVisible();

      // Activate: the storefront API serves this flow.
      await page.getByRole('button', { name: 'Aktivləşdir' }).click();
      const confirm = page.getByRole('dialog');
      await expect(confirm.getByRole('button', { name: 'Ləğv et' })).toBeFocused();
      if (!phone) await check(page, 'confirm-activate', width);
      await confirm.getByRole('button', { name: 'Aktivləşdir' }).click();
      await expect(page.getByText('Axın aktivləşdirildi.')).toBeVisible();
      const live = await (await page.request.get(`${E2E_APP_ORIGIN}/api/v1/discovery`)).json();
      expect(live.flow.steps.map((s: { title: string }) => s.title)).toEqual([
        'İkinci sual?',
        'Büdcəniz?',
      ]);
      await check(page, phone ? 'desktop-build' : 'active', width);

      if (phone) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`${URL}?flow=${flowId}`);
        await expect(page.getByText('Telefonda yalnız baxış mümkündür.')).toBeVisible();
        await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Yeni addım' })).toHaveCount(0);
        await check(page, 'phone-list', width);
        await page.getByRole('button', { name: /İkinci sual/ }).click();
        await expect(page.getByLabel('Sual', { exact: true })).toBeDisabled();
        await check(page, 'phone-step', width);
        await page.setViewportSize({ width: 1024, height: 800 });
        await page.goto(`${URL}?flow=${flowId}`);
      }

      // Delete a step, archive, delete the flow.
      await page
        .getByRole('button', { name: /İkinci sual/ })
        .first()
        .click();
      await page.getByRole('button', { name: 'Addımı sil' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Sil', exact: true }).click();
      await expect(page.getByText('Addım silindi.')).toBeVisible();
      await page.getByRole('button', { name: 'Arxivlə' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Arxivlə' }).click();
      await expect(page.getByText('Axın arxivləndi.')).toBeVisible();
      await page.getByRole('button', { name: 'Axını sil' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Sil', exact: true }).click();
      await expect(page.getByText('Axın silindi.')).toBeVisible();
    });
  });
}

const API = '**/api/v1/admin/discovery-flows';

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/discovery-${name}.png`, fullPage: true });
  }
}

test.describe('gift discovery states and resize', () => {
  test.use({ storageState: OWNER_STATE, viewport: { width: 1024, height: 800 } });

  test('loading, error with retry and no-flow states', async ({ page }) => {
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      let mode: 'hang' | 'fail' | 'empty' = 'hang';
      await page.route(API, async (route) => {
        if (mode === 'hang') return;
        if (mode === 'fail') return route.fulfill({ status: 500, body: '{}' });
        return route.fulfill({ json: { items: [] } });
      });
      const overflow = async (name: string) => {
        await shot(page, `${name}-${width}`);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        ).toBeLessThanOrEqual(0);
        await expectNoAxeViolations(page);
      };
      await page.goto(URL);
      await expect(page.getByRole('main').locator('[class*="skeleton"]').first()).toBeVisible();
      await overflow('loading');
      mode = 'fail';
      await page.reload();
      await expect(page.getByRole('main').getByRole('button', { name: /Yenidən/ })).toBeVisible();
      await overflow('error');
      mode = 'empty';
      await page
        .getByRole('main')
        .getByRole('button', { name: /Yenidən/ })
        .click();
      await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
      await expect(page.getByText('Hələ axın yoxdur')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Yeni axın' })).toHaveCount(
        width < 768 ? 0 : 1,
      );
      await overflow('noflow');
      await page.unroute(API);
    }
  });

  test('storefront reflection, resize, show-server, staged order on resize', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto(URL);
    await page.getByRole('button', { name: 'Yeni axın' }).click();
    await page.getByRole('dialog').getByLabel('Axının adı').fill('QA probe');
    await page.getByRole('dialog').getByRole('button', { name: 'Yadda saxla' }).click();
    await expect(page.getByText('Axın yaradıldı.')).toBeVisible();
    for (const question of ['Probe büdcə bir?', 'Probe büdcə iki?']) {
      await page.getByRole('button', { name: 'Yeni addım' }).click();
      await expect(page.getByRole('heading', { level: 2, name: 'Yeni addım' })).toBeVisible();
      await page.getByLabel('Addımın növü').selectOption('price_band');
      await page.getByLabel('Sual', { exact: true }).fill(question);
      for (const [n, label, field] of [
        [1, 'Ucuz seçim', 'Maksimum (AZN)'],
        [2, 'Baha seçim', 'Minimum (AZN)'],
      ] as const) {
        await page.getByRole('button', { name: 'Seçim əlavə et' }).click();
        const option = page.getByRole('group', { name: `Seçim ${n}`, exact: true });
        await option.getByLabel('Ad', { exact: true }).fill(label);
        await option.getByLabel(field).fill('50');
      }
      await page.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(
        page.getByRole('button', { name: new RegExp(`^${question.slice(0, -1)}\\? 2 seçim`) }),
      ).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Addımı redaktə et' })).toBeVisible();
    }
    await page.getByRole('button', { name: 'Aktivləşdir' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Aktivləşdir' }).click();
    await expect(page.getByText('Axın aktivləşdirildi.')).toBeVisible();

    const store = await page.context().newPage();
    await store.goto(`${E2E_APP_ORIGIN}/hediyye-tap`);
    await expect(store.getByText('Probe büdcə bir?').first()).toBeVisible();
    await shot(store, 'storefront-before');

    // Edit the live step; the storefront must show the new text on reload.
    const question = page.getByLabel('Sual', { exact: true });
    await page.getByRole('button', { name: /^Probe büdcə bir\? 2/ }).click();
    await expect(question).toHaveValue('Probe büdcə bir?');
    await question.fill('Probe dəyişən sual?');
    // Resize with dirty editor: input kept and still editable, down to phone and back.
    for (const width of [320, 375, 768, 1440, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(question).toHaveValue('Probe dəyişən sual?');
      await expect(question).toBeEnabled();
      await shot(page, `resize-dirty-${width}`);
    }
    await page.getByRole('button', { name: 'Yadda saxla', exact: true }).click();
    await expect(page.getByText('Addım yadda saxlanıldı.')).toBeVisible();
    await store.reload();
    await expect(store.getByText('Probe dəyişən sual?').first()).toBeVisible();
    await store.close();

    // Conflict, then "show the new version": server value replaces typed input.
    const flowId = new globalThis.URL(page.url()).searchParams.get('flow') ?? '';
    await page.evaluate(async (id) => {
      const base = `/api/v1/admin/discovery-flows/${id}`;
      const flow = await (await fetch(base)).json();
      await fetch(base, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'if-match': `"${flow.version}"` },
        body: JSON.stringify({ name: 'QA probe server' }),
      });
    }, flowId);
    await question.fill('Köhnə yazı');
    await page.getByRole('button', { name: 'Yadda saxla', exact: true }).click();
    await expect(page.getByText('Axın başqa istifadəçi tərəfindən')).toBeVisible();
    await page.getByRole('button', { name: /yeni versiya|göstər/i }).click();
    await expect(question).toHaveValue('Probe dəyişən sual?');
    await expect(page.getByLabel('Axın', { exact: true })).toContainText('QA probe server');

    // Staged step order survives a trip through a phone width and stays usable.
    await page.getByRole('button', { name: 'Bağla' }).click();
    await page.getByRole('button', { name: 'Probe büdcə iki?: yuxarı' }).click();
    await expect(page.getByText('Sıralama dəyişdirildi')).toBeVisible();
    await page.setViewportSize({ width: 375, height: 800 });
    await shot(page, 'staged-phone-375');
    await expect.soft(page.getByRole('button', { name: /^Probe büdcə iki\? 2/ })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Sıranı saxla' })).toBeEnabled();

    // Leave no active flow behind: the storefront spec starts from the unavailable state.
    const status = await page.evaluate(async (id) => {
      const base = `/api/v1/admin/discovery-flows/${id}`;
      const flow = await (await fetch(base)).json();
      const res = await fetch(base, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'if-match': `"${flow.version}"` },
        body: JSON.stringify({ status: 'archived' }),
      });
      return res.status;
    }, flowId);
    expect(status).toBe(200);
  });
});
