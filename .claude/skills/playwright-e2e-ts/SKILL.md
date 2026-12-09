---
name: playwright-e2e-ts
description: Playwright Test (TypeScript) conventions for MAĞARA - config with system Chrome locally and all engines in CI, locator and fixture rules, authenticated storage state for customer and staff (TOTP), axe accessibility checks, traces, visual snapshot policy, and flake control. Use when writing, running, or reviewing end-to-end tests.
---

# Playwright E2E (TypeScript)

Version scope: @playwright/test 1.65.2, @axe-core/playwright 4.14.1 (ADR-011). Docs: https://playwright.dev/docs/intro, https://playwright.dev/docs/best-practices. The installed `webapp-testing` skill is Python-based ad-hoc browser checking; use this skill for the committed TypeScript suite.

## Config (`playwright.config.ts`)
- `testDir: 'e2e'`, `fullyParallel: true`, `forbidOnly: !!process.env.CI`, `retries: CI ? 2 : 0`, `workers: CI ? 2-4 : undefined`, `reporter: CI ? [['html'],['github']] : 'list'`.
- `use: { baseURL, trace: 'on-first-retry', screenshot: 'only-on-failure', video: 'off', locale: 'az-AZ', timezoneId: 'Asia/Baku' }`.
- Projects: local default `{ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } }` (system Chrome, no browser download); CI adds chromium, firefox, webkit, and one mobile viewport project (`devices['Pixel 7']` / `iPhone`). Gate merges on chromium+mobile at least; full matrix nightly if CI time matters (decision for devops/QA).
- `webServer`: start the built app (`npm run start` against standalone build) with a test DB, `reuseExistingServer: !CI`, `timeout` generous. Never point E2E at production or a shared DB.

## Test design
- Test user journeys from the acceptance criteria, not implementation details. One behaviour per test, independent, own data (create via API/DB helper in fixtures, not through the UI unless that is the journey).
- Locators by role/label/text: `getByRole('button', { name })`, `getByLabel`, `getByTestId` only as last resort. No CSS/XPath chains, no `waitForTimeout`. Rely on web-first assertions (`await expect(locator).toBeVisible()`), which auto-wait.
- Assert user-visible Azerbaijani strings via the message catalogue constants where practical to avoid drift.
- Mock only third parties (payment sandbox, mailer file adapter reads), never our own API in journey tests. Email: read the file-adapter outbox to get reset links/OTP-like content.

## Fixtures and auth
- Custom `test.extend` fixtures: `db` (reset/seed helper against the test DB), `customerPage`, `staffPage`.
- Authenticate once per worker/project in a `setup` project, save `storageState` to `e2e/.auth/<role>.json` (gitignored), reuse. Never commit storage state.
- Staff 2FA: the test environment seeds a staff user with a known TOTP secret from a test-only env var; the fixture computes the code (`otpauth`/`@oslojs/otp`) at login time. That seed/env path must be impossible in production (config guard + test).
- Payments use the sandbox adapter and assert the visible "test payment" labelling.

## Accessibility
- `new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag22aa']).analyze()` on every key page state (home, catalog, product, cart, checkout, account, admin lists, modals open). Expect zero violations; disable a rule only with a comment linking an issue. Axe does not replace keyboard testing: add tests that Tab/Enter/Escape work for dialogs, combobox, menus.

## Visual snapshots
- Off by default. Allowed only for stable, token-driven components in one pinned browser/OS (CI container), `maxDiffPixelRatio` small, `animations: 'disabled'`, masks for dynamic regions. Update snapshots only in a reviewed commit with the reason.

## Traces and debugging
- Open traces from CI artifacts (`npx playwright show-trace`); upload `playwright-report` and `test-results` on failure only. Reproduce a flake with `--repeat-each=20` before fixing; fix the cause (await a state, not time).

## Pitfalls
- Shared mutable DB state between parallel tests: scope data per test (unique emails/slugs) or per worker schema.
- Running against `next dev` (slow, different caching/CSP): E2E must run against the production build.
- Testing Safari/WebKit locally on non-macOS: CI only.
- Network idle waits (`networkidle`) are discouraged; wait for a concrete UI signal.
