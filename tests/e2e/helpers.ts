import { readFileSync } from 'node:fs';
import { decodeBase32 } from '@oslojs/encoding';
import { generateHOTP } from '@oslojs/otp';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import {
  E2E_ADMIN_ORIGIN,
  E2E_STATE_FILE,
  type E2eAccount,
  type E2eState,
} from '../../scripts/e2e/env';

export const ADMIN = E2E_ADMIN_ORIGIN;

export function state(): E2eState {
  return JSON.parse(readFileSync(E2E_STATE_FILE, 'utf8')) as E2eState;
}

/** Current 6-digit code for the account's test secret (30 s period, same as the server). */
export function totpNow(account: E2eAccount, offsetSteps = 0): string {
  const step = Math.floor(Date.now() / 1000 / 30) + offsetSteps;
  return generateHOTP(decodeBase32(account.totpSecret), BigInt(step), 6);
}

let ipCounter = 0;
/** Gives this browser context its own client IP so the per-IP auth rate limit never couples tests. */
export async function ownClientIp(page: Page): Promise<void> {
  const n = ++ipCounter + (process.pid % 200) * 256;
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': `10.9.${n >> 8}.${n & 255}` });
}

/** Password then TOTP sign-in through the UI; resolves once the admin home is shown. */
export async function signIn(page: Page, account: E2eAccount): Promise<void> {
  await ownClientIp(page);
  await page.goto(`${ADMIN}/admin/giris`);
  await page.getByLabel('E-poçt').fill(account.email);
  await page.getByLabel('Şifrə', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Daxil ol' }).click();
  await page.getByLabel('Doğrulama kodu').fill(totpNow(account));
  await page.getByRole('button', { name: 'Təsdiq et' }).click();
  await expect(page).toHaveURL(`${ADMIN}/admin`);
}

/** Documented exceptions only: [rule id, reason]. Empty means zero violations are accepted. */
export const AXE_ALLOW: Record<string, string> = {};

export async function expectNoAxeViolations(page: Page, scope?: string): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  if (scope) builder = builder.include(scope);
  const { violations } = await builder.analyze();
  const rest = violations.filter((v) => !(v.id in AXE_ALLOW));
  expect(
    rest.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([]);
}

export const AUTH_DIR = 'tests/e2e/.auth';
export const OWNER_STATE = `${AUTH_DIR}/owner.json`;
export const SUPPORT_STATE = `${AUTH_DIR}/support.json`;
export const SIGNED_OUT = { cookies: [], origins: [] };
