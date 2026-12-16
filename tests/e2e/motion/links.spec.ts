import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN, OWNER_STATE } from '../helpers';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';

// MG-163: text links never underline; hover and keyboard focus change the colour only.
const HOME = `${E2E_APP_ORIGIN}/az`;
const LOGIN = `${E2E_APP_ORIGIN}/az/hesab/daxil-ol`;

const look = (l: Locator) =>
  l.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      color: s.color,
      line: s.textDecorationLine,
      bar: getComputedStyle(el, '::after').content,
    };
  });
const box = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height };
  });

async function expectColourOnlyFeedback(page: Page, link: Locator) {
  await link.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const before = await box(link);
  const rest = await look(link);
  expect(rest).toMatchObject({ line: 'none', bar: 'none' });
  await link.hover();
  await expect.poll(async () => (await look(link)).color).not.toBe(rest.color);
  expect(await look(link)).toMatchObject({ line: 'none', bar: 'none' });
  expect(await box(link)).toEqual(before);
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await look(link)).color).toBe(rest.color);
  await link.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(link).toBeFocused();
  await expect.poll(async () => (await look(link)).color).not.toBe(rest.color);
  expect(await look(link)).toMatchObject({ line: 'none', bar: 'none' });
  expect(await box(link)).toEqual(before);
}

test.describe('storefront links', () => {
  test('footer: colour on hover and keyboard focus, no underline, no layout shift', async ({
    page,
  }) => {
    await page.goto(HOME);
    const link = page.getByRole('contentinfo').locator('a.mg-link-nav').first();
    await expectColourOnlyFeedback(page, link);
  });

  test('auth link: colour on hover and focus, no underline', async ({ page }) => {
    await page.goto(LOGIN);
    await expectColourOnlyFeedback(page, page.getByRole('main').locator('a.mg-link-nav').first());
  });
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 412, height: 915 } });
  test('no hover colour on touch devices', async ({ page }) => {
    await page.goto(HOME);
    const link = page.getByRole('contentinfo').locator('a.mg-link-nav').first();
    expect(await page.evaluate(() => matchMedia('(hover: hover)').matches)).toBe(false);
    const rest = await look(link);
    await link.hover();
    expect(await look(link)).toEqual(rest);
  });
});

test.describe('admin nav', () => {
  test.use({ storageState: OWNER_STATE, viewport: { width: 1280, height: 800 } });
  test('hover recolours the nav link without underline or shift', async ({ page }) => {
    await page.goto(`${ADMIN}/admin`);
    await expectColourOnlyFeedback(page, page.getByRole('navigation').getByRole('link').nth(1));
  });
});
