import { expect, test, type Locator } from '@playwright/test';
import { ADMIN, OWNER_STATE } from '../helpers';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';

// MG-098: animated underline links (storefront footer + auth) and the restrained admin nav underline.
const HOME = `${E2E_APP_ORIGIN}/az`;
const LOGIN = `${E2E_APP_ORIGIN}/az/hesab/daxil-ol`;

const barScale = (l: Locator) =>
  l.evaluate((el) => {
    const m = getComputedStyle(el, '::after').transform;
    return m === 'none' ? 0 : Number(m.slice(7).split(',')[0]);
  });
const settle = (l: Locator) =>
  l.evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => 0))),
  );
const box = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height };
  });

test.describe('storefront links', () => {
  test('footer: bar on hover and keyboard focus, no layout shift', async ({ page }) => {
    await page.goto(HOME);
    const link = page.getByRole('contentinfo').locator('a.mg-link-nav').first();
    await link.scrollIntoViewIfNeeded();
    const before = await box(link);
    expect(await barScale(link)).toBe(0);
    await link.hover();
    await settle(link);
    await expect.poll(() => barScale(link)).toBe(1);
    expect(await box(link)).toEqual(before);
    await page.mouse.move(0, 0);
    await settle(link);
    expect(await barScale(link)).toBe(0);
    await link.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect.poll(() => barScale(link)).toBe(1);
    expect(await box(link)).toEqual(before);
  });

  test('auth link: bar on hover', async ({ page }) => {
    await page.goto(LOGIN);
    const link = page.getByRole('main').locator('a.mg-link-nav').first();
    await link.hover();
    await settle(link);
    await expect.poll(() => barScale(link)).toBe(1);
  });

  test('reduced motion: transition is instant', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(HOME);
    const link = page.getByRole('contentinfo').locator('a.mg-link-nav').first();
    const ms = await link.evaluate(
      (el) => parseFloat(getComputedStyle(el, '::after').transitionDuration) * 1000,
    );
    expect(ms).toBeLessThan(1);
    await link.hover();
    await expect.poll(() => barScale(link)).toBe(1);
  });
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 412, height: 915 } });
  test('no hover bar on touch devices', async ({ page }) => {
    await page.goto(HOME);
    const link = page.getByRole('contentinfo').locator('a.mg-link-nav').first();
    expect(await page.evaluate(() => matchMedia('(hover: hover)').matches)).toBe(false);
    await link.hover();
    await settle(link);
    expect(await barScale(link)).toBe(0);
  });
});

test.describe('admin nav', () => {
  test.use({ storageState: OWNER_STATE, viewport: { width: 1280, height: 800 } });
  test('hover underlines the nav link without shifting it', async ({ page }) => {
    await page.goto(`${ADMIN}/admin`);
    const link = page.getByRole('navigation').getByRole('link').nth(1);
    const before = await box(link);
    const line = () => link.evaluate((el) => getComputedStyle(el).textDecorationLine);
    expect(await line()).toBe('none');
    await link.hover();
    expect(await line()).toContain('underline');
    expect(await box(link)).toEqual(before);
  });
});
