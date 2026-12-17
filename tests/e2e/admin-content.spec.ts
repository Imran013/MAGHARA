import { expect, test, type Page } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../scripts/e2e/env';
import { ADMIN, OWNER_STATE, expectNoAxeViolations, signIn, state, totpNow } from './helpers';

// MG-222: admin content screens (pages, home blocks, menus, contact settings) and the Organization
// JSON-LD on the storefront home, against the real API.
const SUFFIX = Date.now();
const SLUG = `e2e-sehife-${SUFFIX}`;
const TITLE = `E2E sehife ${SUFFIX}`;
const HERO_A = `Blok A ${SUFFIX}`;
const HERO_B = `Blok B ${SUFFIX}`;
const WIDTHS = [320, 768, 1280];

const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const settled = (page: Page) =>
  expect(page.getByRole('main').locator('[class*="skeleton"]')).toHaveCount(0);

async function audit(page: Page, name: string): Promise<void> {
  const before = page.viewportSize()!;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await page.evaluate(() => {
      const el = document.documentElement;
      const boxes = [el, ...document.querySelectorAll('main [role="region"], dialog[open]')];
      return Math.max(...boxes.map((box) => box.scrollWidth - box.clientWidth));
    });
    expect(overflow, `${name} overflow @${width}`).toBeLessThanOrEqual(0);
    const underlined = await page.evaluate(() =>
      [...document.querySelectorAll('main *')]
        .filter((el) => getComputedStyle(el).textDecorationLine.includes('underline'))
        .map((el) => el.tagName),
    );
    expect(underlined, `${name} underlined @${width}`).toEqual([]);
    await expectNoAxeViolations(page);
  }
  await page.setViewportSize(before);
}

test.describe.configure({ mode: 'serial', timeout: 180_000 });

test.describe('owner content admin', () => {
  test.use({ storageState: OWNER_STATE, viewport: { width: 1280, height: 800 } });

  test('create and publish a page', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/sehifeler`);
    await expect(h1(page)).toHaveText('Səhifələr');
    await settled(page);
    await audit(page, 'pages-list');

    await page.getByRole('link', { name: 'Yeni səhifə' }).first().click();
    await expect(h1(page)).toHaveText('Yeni səhifə');
    const az = page.getByRole('group', { name: 'Azərbaycan' });
    await az.getByLabel('Başlıq').fill(TITLE);
    await az.getByLabel('Ünvan (slug)').fill(SLUG);
    await az.getByLabel('Mətn (Markdown)').fill('# Salam\n\nE2E mətni.');
    await audit(page, 'page-new');
    await page.getByRole('button', { name: 'Yadda saxla' }).click();
    await expect(h1(page)).toHaveText(TITLE);

    await page.getByRole('button', { name: 'Dərc et' }).click();
    await expect(page.getByText('Səhifə dərc edildi.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Dərcdən çıxar' })).toBeVisible();
    await audit(page, 'page-published');

    const res = await page.request.get(`${E2E_APP_ORIGIN}/${SLUG}`);
    expect(res.status()).toBe(200);
  });

  test('home blocks: add, keyboard reorder, schedule', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/ana-sehife`);
    await expect(h1(page)).toHaveText('Ana səhifə blokları');
    await settled(page);

    for (const title of [HERO_A, HERO_B]) {
      await page.getByRole('button', { name: 'Blok əlavə et' }).click();
      const dialog = page.getByRole('dialog', { name: 'Yeni blok' });
      await dialog.getByLabel('Başlıq').first().fill(title);
      if (title === HERO_A) await audit(page, 'block-form');
      await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
      await expect(page.getByText('Blok saxlandı.')).toBeVisible();
      await expect(dialog).toBeHidden();
    }
    const list = page.getByRole('list', { name: 'Ana səhifə blokları' });
    const rows = list.locator('> li');
    await expect(rows.filter({ hasText: HERO_A })).toHaveCount(1);
    const names = async () =>
      (await rows.allInnerTexts()).map((t) =>
        t.includes(HERO_A) ? 'A' : t.includes(HERO_B) ? 'B' : '?',
      );
    const before = await names();
    const first = before[0]!;
    const second = before[1]!;
    const firstTitle = first === 'A' ? HERO_A : HERO_B;

    // Keyboard only: focus the Down button, press Enter, then save the staged order.
    await page.getByRole('button', { name: `${firstTitle}: aşağı apar` }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Sıralama dəyişdirildi, hələ saxlanılmayıb.')).toBeVisible();
    await page.getByRole('button', { name: 'Sıranı saxla' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Sıralama saxlanıldı.').first()).toBeAttached();
    await expect.poll(names).toEqual([second, first].concat(before.slice(2)));
    await page.reload();
    await settled(page);
    expect(await names()).toEqual([second, first].concat(before.slice(2)));

    // Schedule block A in the future and publish it: shows the scheduled badge.
    await page.getByRole('button', { name: `Redaktə: ${HERO_A}` }).click();
    const dialog = page.getByRole('dialog', { name: 'Bloku redaktə et' });
    await dialog.getByLabel('Status').selectOption('published');
    await dialog.getByLabel('Başlama (Bakı vaxtı)').fill('2099-01-01T10:00');
    await dialog.getByLabel('Bitmə (Bakı vaxtı)').fill('2099-02-01T10:00');
    await audit(page, 'block-schedule');
    await dialog.getByRole('button', { name: 'Yadda saxla' }).click();
    await expect(page.getByText('Blok saxlandı.')).toBeVisible();
    await expect(
      rows.filter({ hasText: HERO_A }).getByText('Cədvəldə', { exact: true }),
    ).toBeVisible();
    await audit(page, 'blocks-list');

    // Clean up so the storefront home keeps its default content.
    for (const title of [HERO_A, HERO_B]) {
      await page.getByRole('button', { name: `Sil: ${title}` }).click();
      await page
        .getByRole('dialog', { name: 'Bloku sil' })
        .getByRole('button', { name: 'Sil', exact: true })
        .click();
      await expect(page.getByText('Blok silindi.')).toBeVisible();
    }
  });

  test('edit a menu', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/naviqasiya`);
    await expect(h1(page)).toHaveText('Naviqasiya');
    await settled(page);
    await page.getByRole('button', { name: 'Element əlavə et' }).first().click();
    const header = page.getByRole('region', { name: 'Başlıq menyusu' });
    await header.getByLabel('Yazı (az)').last().fill(`Menyu ${SUFFIX}`);
    await header.getByLabel('Ünvan', { exact: true }).last().fill('https://example.com/e2e');
    await audit(page, 'menu-edit');
    await page.getByRole('button', { name: 'Menyuları saxla' }).click();
    await expect(page.getByText('Menyular saxlandı.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Yazı (az)', { exact: true }).last()).toBeVisible();
    await expect(page.locator(`input[value="Menyu ${SUFFIX}"]`)).toHaveCount(1);

    // Remove it again.
    await page.getByRole('button', { name: new RegExp(`^Sil: Menyu ${SUFFIX}`) }).click();
    await page.getByRole('button', { name: 'Menyuları saxla' }).click();
    await expect(page.getByText('Menyular saxlandı.')).toBeVisible();
  });

  test('contact settings with step-up', async ({ page }) => {
    // Fresh sign-in so the step-up code (next TOTP step) was never used before.
    await signIn(page, state().owner);
    await page.goto(`${ADMIN}/admin/ayarlar`);
    await expect(h1(page)).toHaveText('Ayarlar');
    await settled(page);
    await audit(page, 'settings');

    await page.getByLabel('Telefon').fill(`[DEMO] +994 12 000 ${String(SUFFIX).slice(-4)}`);
    let calls = 0;
    await page.route('**/api/v1/admin/settings', async (route) => {
      if (route.request().method() !== 'PATCH' || ++calls > 1) return route.continue();
      await route.fulfill({
        status: 401,
        contentType: 'application/problem+json',
        body: JSON.stringify({ type: 'https://x/problems/two-factor-required' }),
      });
    });
    await page.getByRole('button', { name: 'Yadda saxla' }).click();
    const stepUp = page.getByRole('dialog', { name: 'İki addımlı doğrulama' });
    await expect(stepUp).toBeVisible();
    await audit(page, 'settings-step-up');
    await stepUp.getByLabel('Doğrulama kodu').fill(totpNow(state().owner, 1));
    await stepUp.getByRole('button', { name: 'Təsdiq et' }).click();
    await expect(page.getByText('Ayarlar saxlandı.')).toBeVisible();
    expect(calls).toBe(2);
    await page.unroute('**/api/v1/admin/settings');
  });

  test('ana-sehife and naviqasiya axe at three widths', async ({ page }) => {
    for (const path of ['ana-sehife', 'naviqasiya', 'ayarlar', 'sehifeler']) {
      await page.goto(`${ADMIN}/admin/${path}`);
      await settled(page);
      await audit(page, path);
    }
  });
});

test('storefront home carries a nonce-d, valid Organization JSON-LD', async ({ page }) => {
  const res = await page.goto(E2E_APP_ORIGIN);
  const csp = res?.headers()['content-security-policy'] ?? '';
  const scripts = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]')].map(
      (s) => ({ text: s.textContent ?? '', nonce: s.nonce }),
    ),
  );
  expect(scripts.length).toBeGreaterThan(0);
  for (const s of scripts) {
    expect(s.nonce).not.toBe('');
    expect(csp).toContain(`'nonce-${s.nonce}'`);
    expect(s.text).not.toContain('</script');
    expect(s.text).not.toContain('<');
    JSON.parse(s.text);
  }
  const org = scripts
    .map((s) => JSON.parse(s.text) as Record<string, unknown>)
    .find((j) => j['@type'] === 'Organization');
  expect(org).toBeTruthy();
});
