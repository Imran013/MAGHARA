import { appendFileSync, mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ownClientIp } from '../helpers';

// MG-180: every state is measured at five widths; problems are recorded in findings.jsonl (not
// thrown) so one defect does not hide the states after it. Flow steps themselves do assert.
const SHOTS = 'test-results/mg180-shots';
const WIDTHS = [320, 375, 768, 1024, 1440];
const shot = (name: string) => `${SHOTS}/${test.info().project.name}-${name}.png`;

const measure = (page: Page) =>
  page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const label = (el: Element) =>
      `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(' ')[0]} "${(
        el.getAttribute('aria-label') ??
        el.textContent ??
        ''
      )
        .trim()
        .slice(0, 40)}"`;
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && !el.closest('[inert]');
    };
    const small = [
      ...document.querySelectorAll('a[href], button, input, select, textarea, summary'),
    ]
      .filter(shown)
      .flatMap((el) => {
        const input = el as HTMLInputElement;
        // A radio or checkbox is tapped through its label.
        const target = /radio|checkbox/.test(input.type) ? (input.labels?.[0] ?? el) : el;
        const r = target.getBoundingClientRect();
        // Links inside running text are exempt (WCAG 2.5.8 inline exception).
        if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') return [];
        return Math.min(r.width, r.height) < 43.5
          ? [`${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`]
          : [];
      });
    return {
      overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - vw,
      small: [...new Set(small)],
      clipped: [...document.querySelectorAll('body *')]
        .filter(shown)
        .filter((el) => {
          const s = getComputedStyle(el);
          return (
            (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) ||
            (s.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 1)
          );
        })
        .map(label),
      // iOS zooms the page when a focused field has text under 16px.
      zoomFields: [
        ...document.querySelectorAll(
          'input:not([type=radio]):not([type=checkbox]), select, textarea',
        ),
      ]
        .filter((el) => shown(el) && parseFloat(getComputedStyle(el).fontSize) < 16)
        .map((el) => `${label(el)} ${el.id} ${getComputedStyle(el).fontSize}`),
    };
  });

function record(state: string, data: object) {
  mkdirSync(SHOTS, { recursive: true });
  appendFileSync(
    `${SHOTS}/findings.jsonl`,
    JSON.stringify({ engine: test.info().project.name, state, ...data }) + '\n',
  );
}

async function snap(page: Page, state: string, file: string): Promise<void> {
  record(state, { width: page.viewportSize()!.width, ...(await measure(page)) });
  await page.screenshot({ path: shot(file), scale: 'css' });
}

async function audit(page: Page, name: string): Promise<void> {
  await expect(page.locator('[data-state=closing], [data-state=opening]')).toHaveCount(0);
  const original = page.viewportSize()!;
  mkdirSync(SHOTS, { recursive: true });
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(150);
    const m = await measure(page);
    let axe: string[] = [];
    if (width === 375) {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      axe = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
    }
    record(name, { width, ...m, axe });
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height: Math.min(Math.max(height, 800), 4000) });
    await page.screenshot({ path: shot(`${name}-${width}`), scale: 'css' });
  }
  await page.setViewportSize(original);
}

/** On-screen keyboard: the visible area shrinks to about 40%; the focused field must stay usable. */
async function keyboard(page: Page, name: string): Promise<void> {
  const original = page.viewportSize()!;
  const fields = page.locator(
    'main input:visible:not([type=radio]):not([type=checkbox]):not([type=hidden]), main textarea:visible',
  );
  const total = await fields.count();
  record(name, { keyboardFields: total });
  for (let i = 0; i < total; i++) {
    await page.setViewportSize(original);
    await fields.nth(i).tap();
    await page.setViewportSize({ width: original.width, height: 340 });
    const covered = await fields.nth(i).evaluate((el) => {
      el.scrollIntoView({ block: 'nearest' });
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return hit === el || el.contains(hit)
        ? null
        : `${el.id} covered by ${hit?.tagName}.${hit?.getAttribute('class')}`;
    });
    if (covered) record(name, { keyboard: covered });
    if (i === total - 1) await page.screenshot({ path: shot(`${name}-keyboard`), scale: 'css' });
  }
  await page.setViewportSize(original);
}

const go = (page: Page, path: string) => page.goto(path, { waitUntil: 'networkidle' });
const h1 = (page: Page) => page.getByRole('heading', { level: 1 }).first();

test.describe.configure({ timeout: 240_000 });
test.beforeEach(async ({ page }) => ownClientIp(page));

test('home and mobile menu', async ({ page }) => {
  for (const [name, path] of [
    ['home', '/'],
    ['en-home', '/en'],
  ] as const) {
    await go(page, path);
    await expect(h1(page)).toBeVisible();
    await audit(page, name);
  }
  await go(page, '/');
  const menu = page.locator('button[aria-controls][aria-expanded]').first();
  await menu.tap();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  for (const [width, height] of [
    [320, 640],
    [375, 667],
    [768, 800],
    [375, 340],
  ] as const) {
    await page.setViewportSize({ width, height });
    await snap(page, 'menu', `menu-${width}x${height}`);
  }
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('listing and filters', async ({ page }) => {
  for (const [name, path] of [
    ['listing', '/kataloq'],
    ['category', '/kataloq/e2e-shop-kat'],
    ['boxes', '/hediyye-qutulari'],
    ['en-listing', '/en/catalog/e2e-shop-cat'],
  ] as const) {
    await go(page, path);
    await expect(h1(page)).toBeVisible();
    await audit(page, name);
  }
  await go(page, '/kataloq/e2e-shop-kat');
  await page.getByRole('button', { name: 'Filtrlər', exact: true }).tap();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  for (const summary of await dialog.locator('summary').all()) {
    if (await summary.evaluate((el) => !(el.parentElement as HTMLDetailsElement).open))
      await summary.tap();
  }
  for (const [width, height] of [
    [320, 640],
    [375, 667],
    [375, 340],
  ] as const) {
    await page.setViewportSize({ width, height });
    await snap(page, 'filters', `filters-${width}x${height}`);
  }
  await page.setViewportSize({ width: 375, height: 667 });
  await dialog.locator('#f-pmin').fill('1');
  await dialog.getByRole('button', { name: 'Tətbiq et' }).tap();
  await expect(dialog).toBeHidden();
});

test('product and gift box detail', async ({ page }) => {
  for (const [name, path] of [
    ['product', '/mehsul/e2e-shop-kise'],
    ['boxdetail', '/hediyye-qutulari/e2e-shop-dest'],
    ['boxdetail-long', '/hediyye-qutulari/e2e-uzun-dest'],
    ['en-product', '/en/product/e2e-shop-kise-en'],
  ] as const) {
    await go(page, path);
    await expect(h1(page)).toBeVisible();
    await audit(page, name);
  }
});

test('gift box builder', async ({ page }) => {
  await go(page, '/oz-qutunu-yarat');
  await audit(page, 'builder-1');
  await page.getByRole('radio', { name: /E2E Alış qutusu/ }).check();
  const next = page.getByRole('button', { name: 'Davam et', exact: true });
  await next.tap();
  await page.getByRole('tab', { name: 'E2E Alış' }).tap();
  await audit(page, 'builder-2');
  await page.getByRole('button', { name: /^Qutuya əlavə et: E2E Alış Kisəsi/ }).tap();
  await audit(page, 'builder-2-added');
  await next.tap();
  await keyboard(page, 'builder-3');
  await page
    .getByLabel('Hədiyyə mesajı (könüllü)')
    .fill('Ad günün mübarək, əziz dostum! Şəfəq, gül, çiçək.');
  await audit(page, 'builder-3');
  await next.tap();
  await audit(page, 'builder-4');

  await page.getByRole('button', { name: 'Yenidən başla' }).tap();
  await page.setViewportSize({ width: 320, height: 568 });
  await snap(page, 'builder-restart', 'builder-restart-320');
  await page.getByRole('button', { name: 'Ləğv et' }).tap();

  // 200% zoom: a phone's CSS width halves, desktop 1280 becomes 640, and text-only 200%.
  for (const [zoom, width, height, font] of [
    ['phone', 188, 334, ''],
    ['desktop', 640, 400, ''],
    ['text', 375, 667, '200%'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((f) => (document.documentElement.style.fontSize = f), font);
    record(`builder-zoom-${zoom}`, { width, ...(await measure(page)) });
    await page.screenshot({ path: shot(`builder-zoom-${zoom}`), fullPage: true, scale: 'css' });
  }
});

test('gift discovery', async ({ page }) => {
  await go(page, '/hediyye-tap');
  await expect(h1(page)).toBeVisible();
  for (let step = 1; step <= 8; step++) {
    const options = page.locator('main input[type=radio], main input[type=checkbox]');
    if ((await options.count()) === 0) break;
    await audit(page, `discovery-${step}`);
    const before = (await h1(page).textContent()) ?? '';
    await options.first().check({ force: true });
    await page.getByRole('button', { name: /^(Davam et|Nəticələrə bax)$/ }).tap();
    await expect(h1(page)).not.toHaveText(before);
  }
  await expect(page.getByRole('heading', { name: 'Sizin üçün seçdiklərimiz' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await audit(page, 'discovery-result');
});

async function add(page: Page, path: string, label: string) {
  await go(page, path);
  await page.getByRole('button', { name: label }).tap();
  await expect(page.getByText(/Səbətə əlavə olundu|Added to your cart/)).toBeVisible();
}

for (const locale of ['az', 'en'] as const) {
  test(`cart, checkout, sandbox payment, confirmation (${locale})`, async ({ page }) => {
    const az = locale === 'az';
    const p = az ? '' : 'en-';
    const next = () =>
      page.getByRole('button', { name: az ? 'Davam et' : 'Continue', exact: true });
    await go(page, az ? '/sebet' : '/en/cart');
    await audit(page, `${p}cart-empty`);
    if (az) {
      await add(page, '/hediyye-qutulari/e2e-uzun-dest', 'Səbətə əlavə et');
      await add(page, '/mehsul/e2e-shop-kise', 'Səbətə əlavə et');
    } else await add(page, '/en/product/e2e-shop-kise-en', 'Add to cart');
    await audit(page, `${p}added`);
    await go(page, az ? '/sebet' : '/en/cart');
    await expect(h1(page)).toBeVisible();
    const contents = page.getByText('Tərkibi');
    if (az && (await contents.count())) await contents.first().tap();
    await audit(page, `${p}cart`);

    await go(page, az ? '/sifaris' : '/en/checkout');
    await audit(page, `${p}checkout-contact`);
    await next().tap();
    await audit(page, `${p}checkout-errors`);
    await keyboard(page, `${p}checkout-contact`);
    await page.getByLabel(/^(Ad və soyad|Full name)$/).fill('Əli Məmmədov');
    await page.getByLabel(/^(E-poçt|Email)$/).fill('eli@example.invalid');
    await page.getByLabel(/^(Telefon|Phone)$/).fill('+994 50 123 45 67');
    await next().tap();
    await page.getByLabel(az ? 'Şəhər' : 'City').fill('Bakı');
    await page
      .getByRole('button', { name: az ? 'Çatdırılma üsullarını göstər' : 'Show delivery options' })
      .tap();
    await page.getByRole('radio', { name: az ? /E2E Kuryer/ : /E2E Courier/ }).check();
    await page.getByLabel(az ? 'Küçə və ev ünvanı' : /Street/).fill('Nizami küçəsi 10');
    await audit(page, `${p}checkout-delivery`);
    await keyboard(page, `${p}checkout-delivery`);
    await next().tap();
    await audit(page, `${p}checkout-review`);
    await page.getByLabel(az ? /razıyam/ : /I accept/).check();
    await page.getByRole('button', { name: az ? 'Sifariş ver' : 'Place order' }).tap();
    await expect(page).toHaveURL(/\/odenis\/sandbox\//);
    const approve = page.getByRole('button', { name: az ? 'Təsdiq et' : 'Approve' });
    await expect(approve).toBeVisible();
    await audit(page, `${p}sandbox`);
    if (!az) {
      await page.getByRole('button', { name: 'Decline' }).tap();
      await expect(h1(page)).toHaveText('Payment failed');
      await audit(page, 'en-failed');
      await page.getByRole('button', { name: 'Try again' }).tap();
    }
    await approve.tap();
    await expect(h1(page)).toHaveText(az ? 'Sifarişiniz qəbul edildi' : 'Your order is confirmed');
    await audit(page, `${p}paid`);
  });
}
