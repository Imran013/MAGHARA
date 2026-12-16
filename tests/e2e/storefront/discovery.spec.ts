import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  expect,
  request as pwRequest,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';
import { ADMIN, OWNER_STATE, expectNoAxeViolations } from '../helpers';
import { solidPng } from '../helpers/png';

// MG-161: guided gift discovery against the real API. The unavailable state is checked before the
// flow is seeded; the flow is archived again at the end. DISCOVERY_SHOTS_DIR saves screenshots.
const SHOTS = process.env['DISCOVERY_SHOTS_DIR'];
const WIDTHS = [320, 375, 768, 1024, 1280, 1440];
const AZ = `${E2E_APP_ORIGIN}/hediyye-tap`;
const EN = `${E2E_APP_ORIGIN}/en/find-a-gift`;

interface Entity {
  id: string;
  version: number;
  variants: { inventory: { itemId: string } | null }[];
  steps: { id: string; options: { id: string }[] }[];
}

async function api(
  ctx: APIRequestContext,
  path: string,
  body: unknown,
  version?: number,
  method: 'POST' | 'PATCH' = 'POST',
): Promise<Entity> {
  const res = await ctx.fetch(`${ADMIN}/api/v1/admin${path}`, {
    method,
    data: body,
    headers: {
      'idempotency-key': randomUUID(),
      ...(version === undefined ? {} : { 'if-match': `"${version}"` }),
    },
  });
  if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
  return (await res.json()) as Entity;
}

const owner = () =>
  pwRequest.newContext({ storageState: OWNER_STATE, extraHTTPHeaders: { origin: ADMIN } });

let flow: Entity;

async function seed(): Promise<void> {
  const ctx = await owner();
  try {
    const category = (name: string, slug: string) =>
      api(ctx, '/categories', {
        status: 'published',
        translations: { az: { name, slug }, en: { name: `${name} EN`, slug: `${slug}-en` } },
      });
    const many = await category('E2E Tap Çox', 'e2e-tap-cox');
    const one = await category('E2E Tap Tək', 'e2e-tap-tek');
    const none = await category('E2E Tap Boş', 'e2e-tap-bos');
    const up = await ctx.post(`${ADMIN}/api/v1/admin/media`, {
      multipart: {
        file: { name: 'tap.png', mimeType: 'image/png', buffer: solidPng(600, 750, [90, 80, 110]) },
        altAz: 'E2E tap',
      },
    });
    const media = ((await up.json()) as { id: string }).id;
    const product = async (i: number, categoryId: string) => {
      let p = await api(ctx, '/products', {
        translations: { az: { name: `E2E Tapıntı ${i}`, slug: `e2e-tapinti-${i}` } },
        categoryIds: [categoryId],
        primaryCategoryId: categoryId,
        media: [media],
      });
      p = await api(
        ctx,
        `/products/${p.id}/variants`,
        { sku: `TAP-${i}`, priceMinor: 1000 + i },
        p.version,
      );
      const item = p.variants[0]?.inventory?.itemId;
      await api(ctx, `/inventory/${item}/adjustments`, { delta: 5, reason: 'E2E stok' });
      await api(ctx, `/products/${p.id}/publish`, {}, p.version);
    };
    for (let i = 1; i <= 26; i++) await product(i, many.id);
    await product(27, one.id);

    const option = (az: string, en: string, target: object) => ({
      ...target,
      translations: { az: { label: az }, en: { label: en } },
    });
    flow = await api(ctx, '/discovery-flows', { name: 'E2E Tap' });
    const addStep = async (body: object) => {
      flow = await api(ctx, `/discovery-flows/${flow.id}/steps`, body, flow.version);
    };
    await addStep({
      type: 'category_set',
      selection: 'single',
      isSkippable: false,
      translations: {
        az: { title: 'Kimə hədiyyə alırsınız?', helperText: 'Bir cavab seçin.' },
        en: { title: 'Who is the gift for?', helperText: 'Pick one.' },
      },
      options: [
        option('Ata', 'Father', { categoryId: many.id }),
        option('Həmkar', 'Colleague', { categoryId: one.id }),
      ],
    });
    await addStep({
      type: 'category_set',
      selection: 'multi',
      translations: {
        az: { title: 'Nəyə maraq göstərir?' },
        en: { title: 'What is he into?' },
      },
      options: [
        option('Saatlar və uzun adlı aksesuarlar', 'Watches', { categoryId: many.id }),
        option('Boş rəf', 'Empty shelf', { categoryId: none.id }),
      ],
    });
    await addStep({
      type: 'price_band',
      selection: 'single',
      translations: { az: { title: 'Büdcəniz nə qədərdir?' }, en: { title: 'Your budget?' } },
      options: [
        option('50 ₼-dək', 'Up to 50 AZN', { maxMinor: 5000 }),
        option('50 ₼-dən yuxarı', 'Over 50 AZN', { minMinor: 5001 }),
      ],
    });
    await api(ctx, `/discovery-flows/${flow.id}/activate`, {}, flow.version);
  } finally {
    await ctx.dispose();
  }
}

/** Result URL from option positions `[step, option]`. */
const resultUrl = (base: string, picks: [number, number][], extra = '') =>
  `${base}?step=result${picks
    .map(([s, o]) => `&option=${flow.steps[s]?.options[o]?.id}`)
    .join('')}${extra}`;

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const robots = (page: Page) => page.locator('meta[name=robots]').getAttribute('content');

async function check(page: Page, name: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 0;
  const overflow = await page.evaluate(
    () =>
      Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) -
      document.documentElement.clientWidth,
  );
  expect(overflow, `${name} overflow at ${width}`).toBeLessThanOrEqual(0);
  await expectNoAxeViolations(page, '#main');
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true });
  }
}

test.describe.configure({ mode: 'serial' });

test('no active flow: unavailable state with a catalog link', async ({ page }) => {
  await page.goto(AZ);
  await expect(h1(page, 'Hədiyyə tap hazırda əlçatan deyil')).toBeVisible();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await check(page, 'unavailable-az');
  }
  await page.locator('#main').getByRole('link', { name: 'Bütün hədiyyələr' }).click();
  await expect(page).toHaveURL(/\/kataloq$/);
});

test('seed a flow through the admin API', async () => {
  test.setTimeout(240_000);
  await seed();
});

test('az keyboard only: steps, back, skip, results, shareable URL, load more', async ({ page }) => {
  await page.goto(AZ);
  await expect(h1(page, 'Kimə hədiyyə alırsınız?')).toBeVisible();
  expect(await robots(page)).not.toContain('noindex');
  const next = page.getByRole('button', { name: 'Davam et' });
  await expect(next).toHaveAttribute('aria-disabled', 'true');

  await page.getByRole('radio', { name: 'Ata' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('Seçimlərinizə uyğun nəticə: 26')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(h1(page, 'Nəyə maraq göstərir?')).toBeFocused();
  await page.goBack();
  await expect(h1(page, 'Kimə hədiyyə alırsınız?')).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Ata' })).toBeChecked();
  await next.focus();
  await page.keyboard.press('Enter');

  await page.getByRole('button', { name: 'Keç' }).focus();
  await page.keyboard.press('Enter');
  await expect(h1(page, 'Büdcəniz nə qədərdir?')).toBeFocused();
  await page.getByRole('button', { name: 'Geri' }).click();
  await expect(h1(page, 'Nəyə maraq göstərir?')).toBeFocused();
  await page.getByRole('button', { name: 'Keç' }).click();
  await page.getByRole('button', { name: 'Nəticələrə bax' }).focus();
  await page.keyboard.press('Enter');

  await expect(h1(page, 'Sizin üçün seçdiklərimiz')).toBeFocused();
  await expect(page).toHaveURL(/\?step=result&option=[0-9a-f-]{36}$/);
  await expect(page.getByText('26 nəticədən 24 göstərilir')).toBeVisible();
  await page.getByRole('button', { name: 'Daha çox göstər' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('26 nəticədən 26 göstərilir')).toBeVisible();
  await expect(page.getByRole('link', { name: 'E2E Tapıntı 25' })).toBeFocused();

  // Shared URL: same view on a fresh load, not indexed.
  await page.reload();
  await expect(page.getByText('26 nəticədən 24 göstərilir')).toBeVisible();
  expect(await robots(page)).toContain('noindex');

  await page.getByRole('button', { name: 'Cavabları dəyiş' }).click();
  await expect(h1(page, 'Kimə hədiyyə alırsınız?')).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Ata' })).toBeChecked();
});

test('relaxation with undo, zero state, chip removal, back', async ({ page }) => {
  await page.goto(
    resultUrl(AZ, [
      [0, 0],
      [1, 1],
    ]),
  );
  await expect(page.locator('#main').getByRole('alert')).toContainText(
    '“Nəyə maraq göstərir?” meyarını genişləndirdik',
  );
  await page.getByRole('button', { name: 'Geri qaytar' }).click();
  await expect(page.getByText('Bu seçimlərə uyğun məhsul yoxdur.')).toBeVisible();
  await expect(page).toHaveURL(/relax=false/);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Geri qaytar' })).toBeVisible();
  await page.getByRole('button', { name: /Cavabı sil: Boş rəf/ }).click();
  await expect(page.getByRole('button', { name: /Cavabı sil: Boş rəf/ })).toHaveCount(0);
  await expect(page.getByText('26 nəticədən 24 göstərilir')).toBeVisible();
});

test('loading skeleton, then an error with retry', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let fail = true;
  await page.route('**/api/v1/discovery/results*', async (route) => {
    await held;
    if (fail) await route.fulfill({ status: 500, body: '' });
    else await route.continue();
  });
  await page.goto(resultUrl(AZ, [[0, 0]]));
  await expect(page.getByText('Nəticələr yüklənir')).toBeAttached();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await check(page, 'loading-az');
  }
  release();
  await expect(page.getByText('Nəticələri yükləmək alınmadı.')).toBeVisible();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await check(page, 'error-az');
  }
  fail = false;
  await page.getByRole('button', { name: 'Yenidən cəhd et' }).click();
  await expect(page.getByText('26 nəticədən 24 göstərilir')).toBeVisible();
});

test('en: translated flow, noindex only with a query, unknown ids ignored', async ({ page }) => {
  await page.goto(EN);
  await expect(h1(page, 'Who is the gift for?')).toBeVisible();
  expect(await robots(page)).not.toContain('noindex');
  await page.getByText('Father', { exact: true }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(h1(page, 'Our picks for you')).toBeVisible();
  await expect(page.getByText('Showing 24 of 26')).toBeVisible();
  await expect(page).toHaveURL(/\/en\/find-a-gift\?step=result/);
  await page.goto(`${EN}?step=result&option=${randomUUID()}`);
  await expect(h1(page, 'Our picks for you')).toBeVisible();
  await expect(page.getByRole('button', { name: /Remove answer/ })).toHaveCount(0);
  // Switching language keeps the answers.
  await page.goto(resultUrl(EN, [[0, 0]]));
  await page.locator('footer a[hreflang=az]').click();
  await expect(page).toHaveURL(resultUrl(AZ, [[0, 0]]));
  await expect(page.getByRole('button', { name: /Cavabı sil: Ata/ })).toBeVisible();
});

for (const width of WIDTHS) {
  test(`layout and axe at ${width}px`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 800 });
    for (const [name, base, title, pick] of [
      ['az', AZ, 'Kimə hədiyyə alırsınız?', 'Ata'],
      ['en', EN, 'Who is the gift for?', 'Father'],
    ] as const) {
      await page.goto(base);
      await expect(h1(page, title)).toBeVisible();
      await check(page, `step1-${name}`);
      await page.getByText(pick, { exact: true }).click();
      await expect(page.getByRole('radio', { name: pick })).toBeChecked();
      await page.locator('#main button[type=submit]').click();
      await page.locator('#main input[type=checkbox]').first().check();
      await expect(page.locator('#main form > p[aria-live]')).toContainText('26');
      await check(page, `step2-${name}`);
    }
    await page.goto(resultUrl(AZ, [[0, 0]]));
    await expect(page.getByText('26 nəticədən 24 göstərilir')).toBeVisible();
    await check(page, 'result-az');
    await page.goto(
      resultUrl(AZ, [
        [0, 0],
        [1, 1],
      ]),
    );
    await expect(page.getByRole('button', { name: 'Geri qaytar' })).toBeVisible();
    await check(page, 'relaxed-az');
    await page.goto(
      resultUrl(
        AZ,
        [
          [0, 0],
          [1, 1],
        ],
        '&relax=false',
      ),
    );
    await expect(page.getByText('Bu seçimlərə uyğun məhsul yoxdur.')).toBeVisible();
    await check(page, 'zero-az');
  });
}

test('garbage params, forward, focus after undo, 200% zoom', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const q of [
    'step=0',
    'step=99',
    'step=-1',
    'step=abc',
    'step=result&step=2',
    'option=%3Cscript%3E',
    `step=result&${'option=x&'.repeat(60)}relax=maybe`,
    'step=result&option=&utm_source=a',
  ]) {
    const res = await page.goto(`${AZ}?${q}`);
    expect.soft(res?.status(), q).toBe(200);
    await expect.soft(page.locator('#main h1'), q).toBeVisible();
    await expect.soft(page.locator('#main [aria-busy=true]'), q).toHaveCount(0);
    await expect.soft(page.getByText('Nəticələri yükləmək alınmadı.'), q).toHaveCount(0);
    expect.soft(await robots(page), q).toContain('noindex');
  }
  // Many real options on a single-choice step: one is kept.
  await page.goto(
    resultUrl(AZ, [
      [0, 0],
      [0, 1],
    ]),
  );
  await expect.soft(page.getByRole('button', { name: /Cavabı sil/ })).toHaveCount(1);
  // Back / forward.
  await page.goto(AZ);
  await page.getByRole('radio', { name: 'Ata' }).check();
  await page.getByRole('button', { name: 'Davam et' }).click();
  await page.getByRole('button', { name: 'Keç' }).click();
  await page.goBack();
  await page.goBack();
  await page.goForward();
  await expect.soft(h1(page, 'Nəyə maraq göstərir?')).toBeFocused();
  await page.goForward();
  await expect.soft(h1(page, 'Büdcəniz nə qədərdir?')).toBeFocused();
  // Focus after undo (the control removes itself).
  await page.goto(
    resultUrl(AZ, [
      [0, 0],
      [1, 1],
    ]),
  );
  await page.getByRole('button', { name: 'Geri qaytar' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Bu seçimlərə uyğun məhsul yoxdur.')).toBeVisible();
  // The undo button removes itself; focus must not fall back to <body>.
  await expect.soft(page.locator('body')).not.toBeFocused();
  // 200% zoom of a 1280x800 and 640x800 window = 640 and 320 CSS px.
  for (const [w, hh] of [
    [640, 400],
    [320, 400],
  ] as const) {
    await page.setViewportSize({ width: w, height: hh });
    for (const url of [
      AZ,
      EN,
      resultUrl(AZ, [
        [0, 0],
        [1, 1],
      ]),
    ]) {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      await check(page, `zoom-${url.includes('step') ? 'result' : url === EN ? 'en' : 'az'}`);
    }
  }
  expect.soft(errors).toEqual([]);
});

test('archive the flow', async () => {
  const ctx = await owner();
  try {
    const res = await ctx.get(`${ADMIN}/api/v1/admin/discovery-flows/${flow.id}`);
    const { version } = (await res.json()) as Entity;
    await api(ctx, `/discovery-flows/${flow.id}`, { status: 'archived' }, version, 'PATCH');
  } finally {
    await ctx.dispose();
  }
});
