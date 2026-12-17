import { expect, test, type Page } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';
import { expectNoAxeViolations } from '../helpers';

// MG-197: email change section on /hesab and the token page.
const SHOTS = process.env['ACCOUNT_SHOTS'];
const PASSWORD = 'correct horse battery staple 42';
const TOKEN = 'a'.repeat(43);
const CONFIRM = '**/api/v1/auth/email-change/confirm';

test.use({ extraHTTPHeaders: { 'x-forwarded-for': '10.197.0.1' } });

async function sweep(page: Page, name: string) {
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(over, `${name} overflows at ${width}`).toBeLessThanOrEqual(0);
    if (!SHOTS) continue;
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
}

test('email change section', async ({ page, request }) => {
  test.setTimeout(120_000);
  const email = `emailchg-${Date.now()}@example.invalid`;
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

  const section = page.getByRole('region', { name: 'E-poçt ünvanı' });
  const submit = section.getByRole('button', { name: 'E-poçtu dəyiş' });
  await expectNoAxeViolations(page);

  await submit.press('Enter');
  await expect(section.locator('#email-newEmail')).toBeFocused();
  await section.locator('#email-newEmail').fill('not-an-email');
  await section.locator('#email-currentPassword').fill('x');
  await submit.click();
  await expect(section.locator('[id$="-error"]')).toBeVisible();
  await sweep(page, 'email-validation');

  await section.locator('#email-newEmail').fill('new-address@example.invalid');
  await section.locator('#email-currentPassword').fill('not the password at all');
  await submit.click();
  await expect(section.locator('[id$="-error"]')).toHaveText('Cari şifrə yanlışdır.');

  await page.route('**/api/v1/account/email-change', (route) =>
    route.fulfill({ status: 429, headers: { 'retry-after': '120' } }),
  );
  await submit.click();
  await expect(section.getByRole('alert')).toContainText('2 dəqiqə');
  await page.unroute('**/api/v1/account/email-change');

  await section.locator('#email-currentPassword').fill(PASSWORD);
  await submit.click();
  await expect(section.getByRole('status')).toContainText('mümkündürsə');
  await expect(section.locator('#email-newEmail')).toHaveValue('');
  await expectNoAxeViolations(page);
  await sweep(page, 'email-sent');
});

test('token page states', async ({ page }) => {
  const url = `${E2E_APP_ORIGIN}/hesab/email-deyisimi`;
  let posts = 0;
  await page.route(CONFIRM, (route) => {
    posts += 1;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ state: 'email-changed' }),
    });
  });

  // No fragment: nothing is sent.
  await page.goto(url);
  await expect(page.locator('main [aria-live="polite"]')).toContainText('etibarsızdır');
  await expect(page.getByRole('link', { name: 'Hesabıma qayıt' })).toBeVisible();
  expect(posts).toBe(0);
  await expectNoAxeViolations(page);
  await sweep(page, 'email-token-missing');

  await page.goto('about:blank');
  await page.goto(`${url}#t=${TOKEN}`);
  await expect(page.locator('main [aria-live="polite"]')).toContainText('yenidən daxil olun');
  await expect(page).toHaveURL(url);
  expect(posts).toBe(1);
  await expect(page.getByRole('link', { name: 'Daxil ol' })).toBeVisible();
  await expectNoAxeViolations(page);
  await sweep(page, 'email-token-changed');

  await page.unroute(CONFIRM);
  await page.goto('about:blank');
  await page.goto(`${url}#t=${TOKEN}`);
  await expect(page.locator('main [aria-live="polite"]')).toContainText('etibarsızdır');
  await expect(page.getByRole('link', { name: 'Hesabıma qayıt' })).toBeVisible();
  await sweep(page, 'email-token-invalid');

  await page.route(CONFIRM, (route) => route.fulfill({ status: 500 }));
  await page.goto('about:blank');
  await page.goto(`${url}#t=${TOKEN}`);
  await expect(page.locator('main [aria-live="polite"]')).toContainText('tamamlanmadı');

  const en = await page.goto(`${E2E_APP_ORIGIN}/en/hesab/email-deyisimi`);
  expect(en?.headers()['cache-control']).toContain('no-store');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
});
