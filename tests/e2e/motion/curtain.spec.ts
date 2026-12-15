import { expect, test, type Locator, type Page } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';

// MG-108: cave curtain, earth and impact on nav links and the hero text CTA, stone tool cursor.
const HOME = `${E2E_APP_ORIGIN}/`;
// /kataloq has no page yet: it commits the storefront 404, which the curtain treats like any other page.
const TARGET = /\/kataloq/;

const state = (page: Page) =>
  page
    .locator('[data-state]')
    .first()
    .evaluate((el) => (el as HTMLElement).dataset['state']);
const navLink = (page: Page) =>
  page.getByRole('navigation', { name: 'Əsas menyu' }).getByRole('link', { name: 'Hədiyyələr' });
const delayTarget = (page: Page, ms: number) =>
  page.route(TARGET, async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.continue();
  });
const css = (l: Locator, sel: string, prop: string) =>
  l.evaluate(
    (el, [s, p]) => getComputedStyle(el.querySelector(s as string)!).getPropertyValue(p as string),
    [sel, prop],
  );
const settle = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => 0))));

test.describe('cave curtain', () => {
  test.use({ viewport: { width: 1440, height: 800 } });

  test('internal push closes, then opens after commit', async ({ page }) => {
    await page.goto(HOME);
    await delayTarget(page, 400);
    await navLink(page).click();
    await expect.poll(() => state(page)).toBe('closing');
    await expect(page).toHaveURL(TARGET);
    await expect.poll(() => state(page), { timeout: 3000 }).toBe('idle');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('[data-state]').first()).toBeHidden();
  });

  test('drop and rise are both visibly animated (about 600ms each, with a hold)', async ({
    page,
  }) => {
    await page.goto(HOME);
    await page.waitForLoadState('networkidle');
    const slabY = () =>
      page.evaluate(() => {
        const slab = document.querySelector('[data-state] > div')!;
        return new DOMMatrix(getComputedStyle(slab).transform).m42;
      });
    await navLink(page).click();
    await expect.poll(() => state(page)).toBe('closing');
    await page.waitForTimeout(150);
    const mid = await slabY();
    expect(mid).toBeGreaterThan(-200); // still travelling, not yet covered
    await expect.poll(() => state(page), { timeout: 3000 }).toBe('opening');
    await page.waitForTimeout(150);
    const rise = await slabY();
    expect(rise).toBeLessThan(800); // mid-rise: some travel remains
    await expect.poll(() => state(page), { timeout: 3000 }).toBe('idle');
  });

  test('never shows for first load, skip link or hash change', async ({ page }) => {
    await page.goto(HOME);
    expect(await state(page)).toBe('idle');
    await page.keyboard.press('Tab');
    await page.getByRole('link', { name: 'Əsas məzmuna keç' }).click();
    expect(await state(page)).toBe('idle');
    await page.evaluate(() => {
      location.hash = '#main';
    });
    expect(await state(page)).toBe('idle');
  });

  test('rapid clicks and back leave no overlay', async ({ page }) => {
    await page.goto(HOME);
    await page.waitForLoadState('networkidle');
    await navLink(page).click();
    await expect(page).toHaveURL(TARGET);
    await expect.poll(() => state(page)).toBe('idle');
    await page.route(/hediyye-qutulari/, async (route) => {
      await new Promise((r) => setTimeout(r, 800));
      await route.continue();
    });
    const boxes = page
      .getByRole('navigation', { name: 'Əsas menyu' })
      .getByRole('link', { name: 'Hədiyyə qutuları' });
    await boxes.click();
    await expect.poll(() => state(page)).toBe('closing');
    // Back to the page already shown while another push is pending, then browser back.
    await navLink(page).click();
    await page.goBack();
    // The catalog page is real now, so a repeat click can leave a duplicate history entry.
    if (page.url() !== HOME) await page.goBack();
    await expect(page).toHaveURL(HOME);
    await expect.poll(() => state(page), { timeout: 5000 }).toBe('idle');
    await page.waitForTimeout(1500);
    expect(await state(page)).toBe('idle');
    await expect(page.locator('[data-state]').first()).toBeHidden();
    await page.getByRole('link', { name: 'Hədiyyə tap' }).last().click({ trial: true });
  });

  test('Escape opens at once while navigation continues', async ({ page }) => {
    await page.goto(HOME);
    await page.waitForLoadState('networkidle');
    await delayTarget(page, 1500);
    await navLink(page).click();
    await expect.poll(() => state(page)).toBe('closing');
    await page.keyboard.press('Escape');
    expect(await state(page)).not.toBe('closing');
    await expect(page).toHaveURL(TARGET, { timeout: 8000 });
  });

  test('slow page: opens at the cap, shows a status line, clears on commit', async ({ page }) => {
    await page.goto(HOME);
    await delayTarget(page, 2600);
    await navLink(page).click();
    const status = page.getByRole('status').filter({ hasText: 'Səhifə yüklənir…' });
    await expect(status).toBeVisible({ timeout: 2500 });
    expect(await state(page)).not.toBe('closing');
    await expect(status).toHaveCount(0, { timeout: 5000 });
  });

  test('traverse (back) resets without animation', async ({ page }) => {
    await page.goto(HOME);
    await navLink(page).click();
    await expect(page).toHaveURL(TARGET);
    await expect.poll(() => state(page)).toBe('idle');
    await page.goBack();
    await expect(page).toHaveURL(HOME);
    expect(await state(page)).toBe('idle');
  });

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });
    test('no overlay', async ({ page }) => {
      await page.goto(HOME);
      await delayTarget(page, 400);
      await navLink(page).click();
      expect(await state(page)).toBe('idle');
      await expect(page).toHaveURL(TARGET);
    });
  });
});

test.describe('earth and impact', () => {
  test.use({ viewport: { width: 1440, height: 800 } });

  test('hover plays once, leaving returns, label box never moves', async ({ page }) => {
    await page.goto(HOME);
    const link = navLink(page);
    const label = link.locator('.mg-earth');
    const box0 = await label.boundingBox();
    expect(await css(label, '.mg-earth__soil', 'opacity')).toBe('0');
    await link.hover();
    await settle(page);
    await expect.poll(() => css(label, '.mg-earth__soil', 'opacity')).toBe('1');
    expect(await css(label, '.crack', 'transform')).toBe('matrix(1, 0, 0, 1, 0, 0)');
    expect(await label.boundingBox()).toEqual(box0);
    await page.mouse.move(0, 400);
    await settle(page);
    expect(await css(label, '.mg-earth__soil', 'opacity')).toBe('0');
  });

  test('keyboard focus shows the final state at once with a focus ring', async ({ page }) => {
    await page.goto(HOME);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const link = page.getByRole('navigation', { name: 'Əsas menyu' }).getByRole('link').first();
    await expect(link).toBeFocused();
    expect(await css(link.locator('.mg-earth'), '.mg-earth__soil', 'opacity')).toBe('1');
    expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  });

  test('hero CTA: earth replaces the underline; stone cursor on this link and the nav tabs', async ({
    page,
  }) => {
    await page.goto(HOME);
    const cta = page.locator('#main').getByRole('link', { name: 'Qutulara bax' });
    const line = (l: Locator) => l.evaluate((el) => getComputedStyle(el).textDecorationColor);
    const rest = await line(cta);
    expect(rest).not.toBe('rgba(0, 0, 0, 0)');
    await cta.hover();
    await settle(page);
    expect(await line(cta)).toBe('rgba(0, 0, 0, 0)');
    expect(await css(cta.locator('.mg-earth'), '.mg-earth__soil', 'opacity')).toBe('1');
    const cursor = (l: Locator) => l.evaluate((el) => getComputedStyle(el).cursor);
    expect(await cursor(cta)).toMatch(/stone-tool.*\.svg"\) 2 2, pointer$/);
    expect(await cursor(page.locator('#main').getByRole('link', { name: 'Hədiyyə tap' }))).toBe(
      'pointer',
    );
    expect(await cursor(navLink(page))).toMatch(/stone-tool.*\.svg"\) 2 2, pointer$/);
    expect(await cursor(page.locator('footer a.mg-link-nav').first())).toMatch(
      /stone-tool.*\.svg"\) 2 2, pointer$/,
    );
    const asset = await page.evaluate((c) => c.match(/url\("([^"]+)"\)/)?.[1], await cursor(cta));
    expect((await page.request.get(asset!)).status()).toBe(200);
  });

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });
    test('static soil and cracks, no impact movement', async ({ page }) => {
      await page.goto(HOME);
      const link = navLink(page);
      await link.hover();
      const label = link.locator('.mg-earth');
      await expect.poll(() => css(label, '.mg-earth__soil', 'opacity')).toBe('1');
      expect(await css(label, '.mg-earth__soil', 'translate')).toMatch(/^(none|0px)( 0px)?$/);
    });
  });

  test.describe('touch', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 412, height: 915 } });
    test('no hover effect and no stone cursor; one tap navigates', async ({ page }) => {
      await page.goto(HOME);
      const cta = page.locator('#main').getByRole('link', { name: 'Qutulara bax' });
      expect(await css(cta.locator('.mg-earth'), '.mg-earth__soil', 'opacity')).toBe('0');
      expect(await cta.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer');
      await cta.tap();
      await expect(page).toHaveURL(/hediyye-qutulari/);
    });
  });
});

test.describe('responsive: no horizontal overflow, menu spans the bar', () => {
  for (const width of [320, 375, 768, 1024, 1440]) {
    test(`${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(HOME);
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(await overflow()).toBe(0);
      const menu = page.getByRole('button', { name: 'Menyunu aç' });
      if (await menu.isVisible()) {
        await menu.click();
        const nav = page.getByRole('navigation', { name: 'Mobil menyu' });
        const box = await nav.boundingBox();
        expect(box!.x).toBeLessThanOrEqual(0);
        expect(box!.x + box!.width).toBeGreaterThanOrEqual(width);
        await nav.getByRole('link').first().hover();
        expect(await overflow()).toBe(0);
      }
    });
  }
});
