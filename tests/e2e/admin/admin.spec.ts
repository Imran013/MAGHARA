import { expect, test } from '@playwright/test';
import {
  ADMIN,
  expectNoAxeViolations,
  ownClientIp,
  OWNER_STATE,
  SIGNED_OUT,
  signIn,
  state,
  SUPPORT_STATE,
} from '../helpers';

const NAV = 'navigation';

test.describe('sign-in', () => {
  test.use({ storageState: SIGNED_OUT });

  test('password + TOTP lands on the admin home', async ({ page }) => {
    const { signer: owner } = state();
    await signIn(page, owner);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(owner.fullName).first()).toBeVisible();
  });

  test('a wrong password is refused with the generic message', async ({ page }) => {
    const { signer: owner } = state();
    await ownClientIp(page);
    await page.goto(`${ADMIN}/admin/giris`);
    await page.getByLabel('E-poçt').fill(owner.email);
    await page.getByLabel('Şifrə', { exact: true }).fill('not-the-password-123');
    await page.getByRole('button', { name: 'Daxil ol' }).click();
    await expect(page.getByText('E-poçt, şifrə və ya kod düzgün deyil.')).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/giris/);
  });

  test('an unauthenticated visit to a shell page redirects to sign-in', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/audit`);
    await expect(page).toHaveURL(`${ADMIN}/admin/giris`);
  });
});

test.describe('permissions', () => {
  test.describe('support', () => {
    test.use({ storageState: SUPPORT_STATE });
    test('support sees a filtered nav and gets the forbidden state on guarded pages', async ({
      page,
    }) => {
      await page.goto(`${ADMIN}/admin`);
      const nav = page.getByRole(NAV, { name: 'Admin menyusu' });
      await expect(nav).toBeVisible();
      for (const name of ['İstifadəçilər', 'Rollar', 'Audit jurnalı']) {
        await expect(nav.getByRole('link', { name })).toHaveCount(0);
      }
      for (const path of ['istifadeciler', 'rollar', 'audit']) {
        await page.goto(`${ADMIN}/admin/${path}`);
        await expect(page.getByText('Giriş qadağandır')).toBeVisible();
      }
    });
  });

  test.describe('owner', () => {
    test.use({ storageState: OWNER_STATE });
    test('owner sees all three sections in the nav', async ({ page }) => {
      await page.goto(`${ADMIN}/admin`);
      const nav = page.getByRole(NAV, { name: 'Admin menyusu' });
      for (const name of ['İstifadəçilər', 'Rollar', 'Audit jurnalı']) {
        await expect(nav.getByRole('link', { name })).toBeVisible();
      }
    });
  });
});

test.describe('staff screens (owner)', () => {
  test.use({ storageState: OWNER_STATE });

  test('users list loads and search filters it', async ({ page }) => {
    const { owner, support } = state();
    await page.goto(`${ADMIN}/admin/istifadeciler`);
    await expect(page.getByRole('heading', { name: 'İstifadəçilər', level: 1 })).toBeVisible();
    await expect(page.getByText(owner.email)).toBeVisible();
    await expect(page.getByText(support.email)).toBeVisible();
    await page.getByLabel('Ad və ya e-poçt ilə axtar').fill('Şəfəq');
    await expect(page.getByText(owner.email)).toHaveCount(0);
    await expect(page.getByText(support.email)).toBeVisible();
    await page.getByLabel('Ad və ya e-poçt ilə axtar').fill('yoxdur-belə-biri');
    await expect(page.getByText('Heç nə tapılmadı.')).toBeVisible();
  });

  test('roles screen lists the system roles', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/rollar`);
    await expect(page.getByRole('heading', { name: 'Rollar', level: 1 })).toBeVisible();
    const list = page.getByRole(NAV, { name: 'Rollar siyahısı' });
    await expect(list.getByText('Support')).toBeVisible();
    await expect(list.getByText('Manager')).toBeVisible();
  });

  test('audit log lists entries and the detail drawer opens and closes', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/audit`);
    await expect(page.getByRole('heading', { name: 'Audit jurnalı', level: 1 })).toBeVisible();
    const open = page.getByRole('button', { name: 'Ətraflı' }).first();
    await expect(open).toBeVisible();
    await open.click();
    const drawer = page.getByRole('dialog', { name: 'Audit qeydi' });
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  });

  test('invite dialog traps focus and closes on Escape, returning focus', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/istifadeciler`);
    const opener = page.getByRole('button', { name: 'Dəvət et' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'İstifadəçini dəvət et' });
    await expect(dialog).toBeVisible();
    // Tab many times: focus must never leave the modal dialog.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      // Focus stays in the dialog, or leaves the page for the browser UI (body); never the inert page behind.
      expect(
        await dialog.evaluate((d) => {
          const a = document.activeElement;
          return a === document.body || d.contains(a);
        }),
      ).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });
});

test.describe('accessibility (axe, WCAG 2.1 A/AA)', () => {
  test.use({ storageState: OWNER_STATE });

  test('sign-in', async ({ page, context }) => {
    await context.clearCookies();
    await page.goto(`${ADMIN}/admin/giris`);
    await expect(page.getByRole('button', { name: 'Daxil ol' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('sign-in second step', async ({ page, context }) => {
    await context.clearCookies();
    const { signer: owner } = state();
    await ownClientIp(page);
    await page.goto(`${ADMIN}/admin/giris`);
    await page.getByLabel('E-poçt').fill(owner.email);
    await page.getByLabel('Şifrə', { exact: true }).fill(owner.password);
    await page.getByRole('button', { name: 'Daxil ol' }).click();
    await expect(page.getByLabel('Doğrulama kodu')).toBeVisible();
    await expectNoAxeViolations(page);
  });

  for (const [name, path, heading] of [
    ['home', '', undefined],
    ['users', '/istifadeciler', 'İstifadəçilər'],
    ['roles', '/rollar', 'Rollar'],
    ['audit', '/audit', 'Audit jurnalı'],
  ] as const) {
    test(`signed-in ${name}`, async ({ page }) => {
      await page.goto(`${ADMIN}/admin${path}`);
      if (heading)
        await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
      await expect(page.getByRole('main')).toBeVisible();
      await expectNoAxeViolations(page);
    });
  }

  test('invite dialog open', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/istifadeciler`);
    await page.getByRole('button', { name: 'Dəvət et' }).click();
    await expect(page.getByRole('dialog', { name: 'İstifadəçini dəvət et' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('audit drawer open', async ({ page }) => {
    await page.goto(`${ADMIN}/admin/audit`);
    await page.getByRole('button', { name: 'Ətraflı' }).first().click();
    await expect(page.getByRole('dialog', { name: 'Audit qeydi' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});
