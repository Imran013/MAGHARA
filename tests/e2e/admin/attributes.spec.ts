import { mkdirSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';
import { ADMIN, OWNER_STATE, expectNoAxeViolations } from '../helpers';

// MG-117 (F3): attributes screen against the real admin API: master-detail vs drawer, type rules,
// create / edit / delete, 409 code-taken and in-use, 412 keep-input. Set ADMIN_SHOTS_DIR to save a
// screenshot of every state for visual review (LES-025).
const SHOTS = process.env.ADMIN_SHOTS_DIR;
const WIDTHS = [320, 375, 768, 1024, 1440];
const ASSERT_WIDTHS = new Set([320, 768, 1024]);

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/attributes-${name}-${width}.png`, fullPage: true });
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return Math.max(el.scrollWidth, document.body.scrollWidth) - el.clientWidth;
  });
}

const problem = (slug: string, status: number, errors?: unknown[]) => ({
  status,
  contentType: 'application/problem+json',
  body: JSON.stringify({
    type: `https://x/problems/${slug}`,
    status,
    ...(errors ? { errors } : {}),
  }),
});

for (const width of WIDTHS) {
  const wide = width >= 1024;
  test.describe(`attributes at ${width}px`, () => {
    test.use({ storageState: OWNER_STATE, viewport: { width, height: 800 } });

    test('create, type rules, code-taken, edit and delete', async ({ page }) => {
      const code = `e2e_attr_${width}`;
      const name = `E2E Atribut ${width}`;
      await page.goto(`${ADMIN}/admin/atributlar`);
      await expect(page.getByRole('heading', { level: 1, name: 'Atributlar' })).toBeVisible();
      await expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);
      await shot(page, 'list-initial', width);

      await page.getByRole('link', { name: 'Yeni atribut' }).first().click();
      // Master-detail from 1024; a drawer dialog below.
      const dialog = page.getByRole('dialog');
      if (wide) await expect(dialog).toHaveCount(0);
      else await expect(dialog).toBeVisible();
      const form = page.locator('#attribute-form');
      await expect(form).toBeVisible();
      // Inline editor autofocuses "Kod" (design 4.5); the drawer keeps the native dialog focus.
      if (wide) await expect(form.getByLabel('Kod')).toBeFocused();

      // Empty submit: summary with focus, link moves focus to the field.
      await form.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(form.getByRole('alert')).toContainText('2 xəta var');
      await shot(page, 'form-errors', width);
      await form.getByRole('link', { name: /Kod kiçik hərflə başlamalı/ }).click();
      await expect(form.getByLabel('Kod')).toBeFocused();

      // Type rules: Mətn disables filter/discovery and the axis; Rəqəm shows the unit.
      await form.getByLabel('Filtrdə göstər').check();
      await form.getByLabel('Tip').selectOption('text');
      await expect(form.getByLabel('Filtrdə göstər')).toBeDisabled();
      await expect(form.getByLabel('Filtrdə göstər')).not.toBeChecked();
      await expect(form.getByLabel('Variant oxu')).toBeDisabled();
      await expect(
        page.getByRole('status').filter({ hasText: 'Uyğun olmayan seçimlər söndürüldü.' }),
      ).toBeVisible();
      await expect(form.getByLabel('Ölçü vahidi')).toHaveCount(0);
      await form.getByLabel('Tip').selectOption('number');
      await form.getByLabel('Ölçü vahidi').fill('kq');
      await shot(page, 'form-number', width);

      await form.getByLabel('Kod').fill(code);
      await form.locator('#attr-az-name').fill(name);
      if (ASSERT_WIDTHS.has(width)) await expectNoAxeViolations(page);
      await page.mouse.click(2, 2);
      await expect(form).toBeVisible();
      await form.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Atribut yaradıldı.')).toBeVisible();
      await expect(page).toHaveURL(/attribute=(?!new)/);
      const row = page.getByRole('navigation', { name: 'Atributlar siyahısı' }).getByRole('link', {
        name: new RegExp(name),
      });
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute('aria-current', 'page');
      // Edit mode: code is plain text, not an input.
      await expect(form.locator('input#attr-code')).toHaveCount(0);
      await expect(form.getByText(code, { exact: true })).toBeVisible();
      await shot(page, 'edit-after-create', width);
      if (ASSERT_WIDTHS.has(width)) {
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        await expectNoAxeViolations(page);
      }

      // Same code again: server code-taken on the field, input kept.
      // The drawer is modal: close it (no unsaved input) before reaching the page behind it.
      if (!wide) {
        await page.getByRole('dialog').getByRole('button', { name: 'Bağla' }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
      }
      await page.getByRole('link', { name: 'Yeni atribut' }).first().click();
      const fresh = page.locator('#attribute-form');
      await fresh.getByLabel('Kod').fill(code);
      await fresh.locator('#attr-az-name').fill('Təkrar');
      await fresh.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(fresh.getByText('Bu kod artıq mövcuddur.').first()).toBeVisible();
      await expect(fresh.getByLabel('Kod')).toHaveValue(code);
      await shot(page, 'code-taken', width);

      // Escape with input asks first; Qal keeps it, Ataraq çıx closes.
      if (wide) await fresh.getByRole('button', { name: 'Ləğv et' }).click();
      else await page.keyboard.press('Escape');
      const unsaved = page.getByRole('dialog', { name: 'Yadda saxlanmamış dəyişikliklər var' });
      await expect(unsaved).toBeVisible();
      await expect(unsaved.getByRole('button', { name: 'Qal' })).toBeFocused();
      await shot(page, 'unsaved', width);
      await unsaved.getByRole('button', { name: 'Ataraq çıx' }).click();
      await expect(unsaved).toBeHidden();

      // Edit through the row link.
      await row.click();
      const edit = page.locator('#attribute-form');
      await expect(edit.locator('#attr-az-name')).toHaveValue(name);
      await edit.locator('#attr-az-name').fill(`${name} 2`);
      await edit.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Yadda saxlanıldı.')).toBeVisible();
      await expect(page.getByRole('link', { name: new RegExp(`${name} 2`) })).toBeVisible();

      // Delete: confirmation defaults to Ləğv et.
      await edit.getByRole('button', { name: 'Sil' }).click();
      const confirm = page.getByRole('dialog').filter({ hasText: 'silinəcək' });
      await expect(confirm.getByRole('button', { name: 'Ləğv et' })).toBeFocused();
      await shot(page, 'delete', width);
      await confirm.getByRole('button', { name: 'Sil' }).click();
      await expect(page.getByText('Atribut silindi.')).toBeVisible();
      await expect(page.getByRole('link', { name: new RegExp(`${name} 2`) })).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name: 'Atributlar' })).toBeFocused();
    });

    test('loading, load error, 412 conflict and in-use delete', async ({ page }) => {
      const attribute = {
        id: '0198f2c0-0000-7000-8000-000000000011',
        code: 'stub_attr',
        type: 'single_select',
        unit: null,
        isFilterable: true,
        isDiscovery: false,
        showOnPdp: true,
        isVariantAxis: false,
        position: 1,
        translations: { az: { name: 'Stub Atribut' }, en: null },
        options: [
          { id: 'o1', code: 'a', position: 0, translations: { az: { label: 'A' }, en: null } },
        ],
        version: 3,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-02T10:00:00.000Z',
      };
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/api/v1/admin/attributes**', async (route: Route) => {
        await gate;
        await route.fulfill(problem('internal', 500));
      });
      await page.goto(`${ADMIN}/admin/atributlar`);
      await expect(page.getByRole('status').filter({ hasText: 'Yüklənir' })).toBeVisible();
      await shot(page, 'loading', width);
      release();
      await expect(page.getByRole('main').getByRole('alert')).toContainText('Məlumat yüklənmədi.');
      await shot(page, 'error', width);
      await page.unroute('**/api/v1/admin/attributes**');

      let patches = 0;
      await page.route('**/api/v1/admin/attributes**', async (route: Route) => {
        const request = route.request();
        const url = new URL(request.url());
        const json = (body: unknown) =>
          route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(body),
          });
        if (request.method() === 'GET' && url.pathname.endsWith('/attributes')) {
          return json({ items: [attribute], nextCursor: null });
        }
        if (request.method() === 'GET') {
          return json({
            ...attribute,
            position: 7,
            translations: { az: { name: 'Server Ad' }, en: null },
            version: 4,
          });
        }
        if (request.method() === 'PATCH') {
          patches += 1;
          return route.fulfill(problem('version-mismatch', 412));
        }
        if (request.method() === 'DELETE') {
          return route.fulfill(
            problem('conflict', 409, [{ pointer: '/params/id', code: 'in-use' }]),
          );
        }
        return route.fulfill(problem('forbidden', 403));
      });
      await page.goto(`${ADMIN}/admin/atributlar`);
      await shot(page, 'list-stub', width);
      await page.getByRole('link', { name: /Stub Atribut/ }).click();
      const form = page.locator('#attribute-form');
      // Type is fixed because the attribute has options.
      await expect(form.getByLabel('Tip')).toBeDisabled();
      await expect(
        form.getByText('Tip dəyişdirilə bilməz: bu atributun seçimləri var.'),
      ).toBeVisible();
      await form.getByLabel('Mövqe').fill('2');
      await form.getByRole('button', { name: 'Yadda saxla' }).click();
      const banner = form.getByRole('alert').filter({ hasText: 'başqa istifadəçi' });
      await expect(banner).toBeVisible();
      expect(patches).toBe(1);
      await expect(form.getByLabel('Mövqe')).toHaveValue('2');
      await expect(form.getByText('Serverdə dəyişib: 7')).toBeVisible();
      await expect(form.getByText('Serverdə dəyişib: Server Ad')).toBeVisible();
      await shot(page, 'conflict', width);
      if (ASSERT_WIDTHS.has(width)) await expectNoAxeViolations(page);
      await form.getByRole('button', { name: 'Yeni versiyanı göstər' }).click();
      await expect(form.getByLabel('Mövqe')).toHaveValue('7');

      await form.getByRole('button', { name: 'Sil', exact: true }).click();
      await page
        .getByRole('dialog')
        .filter({ hasText: 'silinəcək' })
        .getByRole('button', { name: 'Sil' })
        .click();
      await expect(page.getByRole('main').getByRole('alert')).toContainText(
        'Bu atributu silmək olmaz',
      );
      await shot(page, 'delete-in-use', width);
    });

    test('switching rows with unsaved input asks first (inline only)', async ({ page }) => {
      test.skip(!wide, 'the drawer is modal: rows cannot be clicked behind it');
      const make = (n: number) => ({
        id: `0198f2c0-0000-7000-8000-00000000002${n}`,
        code: `row_${n}`,
        type: 'boolean',
        unit: null,
        isFilterable: false,
        isDiscovery: false,
        showOnPdp: true,
        isVariantAxis: false,
        position: n,
        translations: { az: { name: `Sətir ${n}` }, en: null },
        options: [],
        version: 1,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-02T10:00:00.000Z',
      });
      await page.route('**/api/v1/admin/attributes**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items: [make(1), make(2)], nextCursor: null }),
        }),
      );
      await page.goto(`${ADMIN}/admin/atributlar`);
      const list = page.getByRole('navigation', { name: 'Atributlar siyahısı' });
      await list.getByRole('link', { name: /Sətir 1/ }).click();
      const form = page.locator('#attribute-form');
      await form.getByLabel('Mövqe').fill('55');

      await list.getByRole('link', { name: /Sətir 2/ }).click();
      const unsaved = page.getByRole('dialog', { name: 'Yadda saxlanmamış dəyişikliklər var' });
      await expect(unsaved).toBeVisible();
      await expect(unsaved.getByRole('button', { name: 'Qal' })).toBeFocused();
      await shot(page, 'row-switch-unsaved', width);

      // Qal: same row, input kept.
      await unsaved.getByRole('button', { name: 'Qal' }).click();
      await expect(unsaved).toBeHidden();
      await expect(page).toHaveURL(/attribute=0198f2c0-0000-7000-8000-000000000021/);
      await expect(form.getByLabel('Mövqe')).toHaveValue('55');

      // Ataraq çıx: switches to the other row with its own values.
      await list.getByRole('link', { name: /Sətir 2/ }).click();
      await unsaved.getByRole('button', { name: 'Ataraq çıx' }).click();
      await expect(page).toHaveURL(/attribute=0198f2c0-0000-7000-8000-000000000022/);
      await expect(form.getByLabel('Mövqe')).toHaveValue('2');

      // Clean form: no dialog, rows switch at once.
      await list.getByRole('link', { name: /Sətir 1/ }).click();
      await expect(unsaved).toHaveCount(0);
      await expect(form.getByLabel('Mövqe')).toHaveValue('1');
    });
  });
}
