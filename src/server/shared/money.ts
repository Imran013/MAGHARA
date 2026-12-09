import 'server-only';
import { DEFAULT_LOCALE, type Locale } from '@/contracts/locales';
/** Money in integer qəpik (ADR-013). Never use floats for amounts. */
export const CURRENCY = 'AZN' as const;

export interface Money {
  readonly amountMinor: number;
  readonly currency: typeof CURRENCY;
}

function assertSafeInt(n: number, what: string): void {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what} must be a safe integer`);
}

export function money(amountMinor: number): Money {
  assertSafeInt(amountMinor, 'amountMinor');
  // Normalise -0 (e.g. -5 * 0) so equality, JSON and formatting never see a negative zero.
  return { amountMinor: amountMinor === 0 ? 0 : amountMinor, currency: CURRENCY };
}

export function add(a: Money, b: Money): Money {
  return money(a.amountMinor + b.amountMinor);
}

export function subtract(a: Money, b: Money): Money {
  return money(a.amountMinor - b.amountMinor);
}

export function multiply(a: Money, quantity: number): Money {
  assertSafeInt(quantity, 'quantity');
  return money(a.amountMinor * quantity);
}

export function sum(items: readonly Money[]): Money {
  return items.reduce((acc, m) => add(acc, m), money(0));
}

/**
 * Percentage of an amount, rounded half-up (half away from zero for negatives).
 * `basisPoints`: 10000 = 100%, 1250 = 12.5%.
 */
export function percentage(a: Money, basisPoints: number): Money {
  assertSafeInt(basisPoints, 'basisPoints');
  const num = BigInt(a.amountMinor) * BigInt(basisPoints);
  const neg = num < 0n;
  const abs = neg ? -num : num;
  const rounded = (abs + 5000n) / 10000n;
  return money(Number(neg ? -rounded : rounded));
}

/**
 * Split `total` proportionally to `weights` using the largest-remainder method, so the parts
 * sum to `total` exactly. Ties go to the lowest index. Zero weights get zero.
 */
export function allocate(total: Money, weights: readonly number[]): Money[] {
  if (weights.length === 0) throw new RangeError('weights must not be empty');
  let weightSum = 0n;
  for (const w of weights) {
    assertSafeInt(w, 'weight');
    if (w < 0) throw new RangeError('weights must be non-negative');
    weightSum += BigInt(w);
  }
  if (weightSum === 0n) throw new RangeError('weights must not all be zero');

  const neg = total.amountMinor < 0;
  const abs = BigInt(Math.abs(total.amountMinor));
  const base = weights.map((w) => (abs * BigInt(w)) / weightSum);
  const remainders = weights.map((w, index) => ({ index, rem: (abs * BigInt(w)) % weightSum }));
  let left = abs - base.reduce((a, b) => a + b, 0n);
  remainders.sort((x, y) => (x.rem === y.rem ? x.index - y.index : x.rem > y.rem ? -1 : 1));
  for (const { index, rem } of remainders) {
    if (left === 0n) break;
    if (rem === 0n) continue;
    base[index] = (base[index] ?? 0n) + 1n;
    left -= 1n;
  }
  return base.map((b) => money(Number(neg ? -b : b)));
}

/** `49,90 ₼`; thousands grouped with ".", NBSP before the symbol (az-AZ style, brand.md). */
export function formatMoney(m: Money, locale: Locale = DEFAULT_LOCALE): string {
  if (locale === 'en') return formatMoneyEn(m);
  const neg = m.amountMinor < 0;
  const abs = Math.abs(m.amountMinor);
  const whole = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const frac = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}${whole},${frac} ₼`;
}

/** `₼49.90`; thousands grouped with ",", symbol first (en). */
function formatMoneyEn(m: Money): string {
  const neg = m.amountMinor < 0;
  const abs = Math.abs(m.amountMinor);
  const whole = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}₼${whole}.${frac}`;
}
