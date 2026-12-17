import { expect, test, type Page } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';
import { expectNoAxeViolations } from '../helpers';

// MG-187: profile, password and address book on /hesab.
const SHOTS = process.env['ACCOUNT_SHOTS'];
const PASSWORD = 'correct horse battery staple 42';
const ADDRESSES = '**/api/v1/account/addresses';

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
    // Chrome tiles `fullPage` captures of this shell: grow the viewport to the document instead.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
}

test.use({ extraHTTPHeaders: { 'x-forwarded-for': '10.187.0.1' } });

test('signed-out visitor is sent to sign in', async ({ page }) => {
  await page.goto(`${E2E_APP_ORIGIN}/hesab`);
  await expect(page).toHaveURL(/\/hesab\/daxil-ol/);
});

test('profile, password and addresses', async ({ page, request }) => {
  test.setTimeout(120_000);
  const email = `account-${Date.now()}@example.invalid`;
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
  await page.goto(`${E2E_APP_ORIGIN}/hesab`);

  const profile = page.getByRole('region', { name: 'Profil' });
  const password = page.getByRole('region', { name: 'Şifrə' });
  const book = page.getByRole('region', { name: 'Ünvanlar' });
  await expect(book.getByText('Hələ yadda saxlanmış')).toBeVisible();
  await expectNoAxeViolations(page);
  await shoot(page, 'empty');

  await profile.locator('#profile-fullName').fill('');
  await profile.locator('#profile-phone').fill('123');
  await profile.getByRole('button', { name: 'Profili yadda saxla' }).press('Enter');
  await expect(profile.locator('#profile-fullName')).toBeFocused();
  await password.getByRole('button', { name: 'Şifrəni dəyiş' }).click();
  await expect(password.locator('#password-currentPassword')).toBeFocused();
  await book.getByRole('button', { name: 'Ünvan əlavə et' }).press('Enter');
  await expect(book.locator('#address-label')).toBeFocused();
  await book.getByRole('button', { name: 'Ünvanı yadda saxla' }).click();
  await expect(book.locator('#address-recipientName')).toBeFocused();
  await shoot(page, 'validation');

  await profile.locator('#profile-fullName').fill('Aysel Quliyeva');
  await profile.locator('#profile-phone').fill('+994 50 123 45 67');
  await profile.getByRole('button', { name: 'Profili yadda saxla' }).click();
  await expect(profile.getByRole('status')).toHaveText('Profiliniz yadda saxlanıldı.');
  await expect(page.getByText('Salam, Aysel Quliyeva.')).toBeVisible();

  await password.locator('#password-currentPassword').fill('not the password at all');
  await password.locator('#password-newPassword').fill('another long phrase for tests 7');
  await password.getByRole('button', { name: 'Şifrəni dəyiş' }).click();
  await expect(password.locator('[id$="-error"]')).toHaveText('Cari şifrə yanlışdır.');
  await password.locator('#password-currentPassword').fill(PASSWORD);
  await password.getByRole('button', { name: 'Şifrəni dəyiş' }).click();
  await expect(password.getByRole('status')).toContainText('Şifrəniz dəyişdirildi');

  const fill = async (label: string) => {
    await book.locator('#address-label').fill(label);
    await book.locator('#address-recipientName').fill('Aysel Quliyeva');
    await book.locator('#address-phone').fill('+994501234567');
    await book.locator('#address-city').fill('Bakı');
    await book.locator('#address-streetLine').fill('Nizami küçəsi 10');
    await book.getByRole('button', { name: 'Ünvanı yadda saxla' }).click();
    await expect(book.getByRole('heading', { name: label })).toBeVisible();
  };
  await fill('Ev');
  await book.getByRole('button', { name: 'Ünvan əlavə et' }).click();
  const long = 'Uzunadlıişünvanıboşluqsuzyazılmışdır';
  await fill(long);
  const second = book.getByRole('listitem').filter({ hasText: long });
  await second.getByRole('button', { name: 'Əsas et' }).click();
  await expect(second.getByText('Əsas ünvan', { exact: true })).toBeVisible();
  await expectNoAxeViolations(page);
  await shoot(page, 'saved');

  const home = book
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Ev', exact: true }) });
  await home.getByRole('button', { name: 'Redaktə et' }).click();
  await expect(book.locator('#address-label')).toBeFocused();
  await shoot(page, 'edit');
  await book.getByRole('button', { name: 'Ləğv et' }).click();
  await expect(home.getByRole('button', { name: 'Redaktə et' })).toBeFocused();
  await home.getByRole('button', { name: 'Sil', exact: true }).press('Enter');
  await expect(home.getByRole('button', { name: 'Ləğv et' })).toBeFocused();
  await shoot(page, 'confirm');

  // 404, 429 and server failure.
  await page.route(`${ADDRESSES}/*`, (route) => route.fulfill({ status: 404 }));
  await home.getByRole('button', { name: 'Bəli, sil' }).click();
  await expect(book.getByRole('alert')).toContainText('artıq mövcud deyil');
  await page.unroute(`${ADDRESSES}/*`);
  await page.route('**/api/v1/account', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 429, headers: { 'retry-after': '120' } })
      : route.continue(),
  );
  await profile.getByRole('button', { name: 'Profili yadda saxla' }).click();
  await expect(profile.getByRole('alert')).toContainText('2 dəqiqə');
  await page.route(ADDRESSES, (route) => route.fulfill({ status: 500 }));
  await page.reload();
  await expect(book.getByRole('button', { name: 'Ünvanları yenidən yüklə' })).toBeVisible();
  await shoot(page, 'load-error');
  await page.unroute(ADDRESSES);

  // 409 on create, then 200% text at 320 px.
  await book.getByRole('button', { name: 'Ünvanları yenidən yüklə' }).click();
  await book.getByRole('button', { name: 'Ünvan əlavə et' }).click();
  await page.route(ADDRESSES, (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 409 }) : route.continue(),
  );
  await book.locator('#address-recipientName').fill('A');
  await book.locator('#address-phone').fill('+994501234567');
  await book.locator('#address-city').fill('Bakı');
  await book.locator('#address-streetLine').fill('1');
  await book.getByRole('button', { name: 'Ünvanı yadda saxla' }).click();
  await expect(book.getByRole('alert')).toContainText('Ən çoxu 10');

  await page.setViewportSize({ width: 320, height: 800 });
  await page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  // The shell clips horizontally, so document overflow alone cannot see a too-wide column.
  const tooWide = await page.evaluate(() =>
    [...document.querySelectorAll('main *')]
      .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1)
      .map((e) => `${e.tagName}.${e.className}`),
  );
  expect(tooWide).toEqual([]);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/text200-320.png`, fullPage: true });

  await page.goto(`${E2E_APP_ORIGIN}/en/hesab`);
  await expect(page.getByRole('heading', { name: 'Addresses' })).toBeVisible();
  await shoot(page, 'en');
});
