import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../../../scripts/e2e/env';

// MG-148: logo links must pass label-content-name-mismatch (WCAG 2.5.3); all rules, not tag-filtered.
for (const path of ['/', '/en', '/kataloq', '/en/catalog']) {
  test(`logo links have no label-content-name-mismatch on ${path}`, async ({ page }) => {
    await page.goto(`${E2E_APP_ORIGIN}${path}`);
    const { violations } = await new AxeBuilder({ page })
      .include('header a[href]')
      .include('footer a[href]')
      .withRules(['label-content-name-mismatch'])
      .analyze();
    expect(violations.map((v) => v.nodes.map((n) => n.html))).toEqual([]);
  });
}

test('heading-order is clean on /kataloq', async ({ page }) => {
  await page.goto(`${E2E_APP_ORIGIN}/kataloq`);
  const { violations } = await new AxeBuilder({ page }).withRules(['heading-order']).analyze();
  expect(violations.map((v) => v.nodes.map((n) => n.html))).toEqual([]);
});
