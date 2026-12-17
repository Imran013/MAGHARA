// Pure helpers for the admin promotion screens. No React, no I/O.
import {
  adminPromotionListQuery,
  PROMOTION_STATUSES,
  valueProblem,
  type PromotionKind,
  type PromotionStatus,
} from '@/contracts/admin-promotions';
import { formatMinor } from '../catalog/money';

export const PROMOTIONS_PATH = '/api/v1/admin/promotions';
export const PROMOTIONS_PAGE = '/admin/promosiyalar';
export const PAGE_SIZE = 24;
export { PROMOTION_STATUSES };

export interface PromotionFilters {
  q: string | null;
  status: PromotionStatus | null;
  offset: number;
}
export const EMPTY_FILTERS: PromotionFilters = { q: null, status: null, offset: 0 };

/** URL -> filters. Malformed values are dropped so a hand-edited URL never causes a 422. */
export function parsePromotionFilters(params: {
  get(key: string): string | null;
}): PromotionFilters {
  const q = params.get('q')?.trim() ?? '';
  const status = params.get('status');
  const offset = Number(params.get('offset'));
  return {
    q: q !== '' && adminPromotionListQuery.shape.q.safeParse(q).success ? q : null,
    status: PROMOTION_STATUSES.find((value) => value === status) ?? null,
    offset: Number.isInteger(offset) && offset > 0 && offset <= 999_999 ? offset : 0,
  };
}

export function hasFilters(f: PromotionFilters): boolean {
  return f.q !== null || f.status !== null;
}

/** Query-string updates for `buildSearch` (null removes the key). */
export function filterUpdates(f: PromotionFilters): Record<string, string | null> {
  return {
    q: f.q,
    status: f.status,
    offset: f.offset > 0 ? String(f.offset) : null,
  };
}

export function promotionsListPath(f: PromotionFilters): string {
  const search = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (f.q) search.set('q', f.q);
  if (f.status) search.set('status', f.status);
  if (f.offset > 0) search.set('offset', String(f.offset));
  return `${PROMOTIONS_PATH}?${search.toString()}`;
}

// ---- Kind: scope + type ------------------------------------------------------------------------

export type DiscountScope = 'order' | 'product';
export type DiscountType = 'percent' | 'fixed' | 'free_delivery';

export function kindOf(scope: DiscountScope, type: DiscountType): PromotionKind {
  if (type === 'free_delivery') return 'free_delivery';
  return scope === 'product'
    ? type === 'percent'
      ? 'product_percent'
      : 'product_fixed'
    : type === 'percent'
      ? 'order_percent'
      : 'order_fixed';
}

export function splitKind(kind: PromotionKind): { scope: DiscountScope; type: DiscountType } {
  if (kind === 'free_delivery') return { scope: 'order', type: 'free_delivery' };
  return {
    scope: kind.startsWith('product_') ? 'product' : 'order',
    type: kind.endsWith('_percent') ? 'percent' : 'fixed',
  };
}

// ---- Number inputs -----------------------------------------------------------------------------

const DECIMAL = /^\d{1,7}([.,]\d{1,2})?$/;

/** "12,5" -> 1250 (qepik or basis points); null when not a plain non-negative decimal. */
export function parseDecimalToMinor(text: string): number | null {
  const trimmed = text.trim();
  if (!DECIMAL.test(trimmed)) return null;
  const [whole = '0', frac = ''] = trimmed.replace(',', '.').split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** 1250 -> "12.5"; 1000 -> "10". Used to fill number inputs from stored values. */
export function minorToDecimal(minor: number): string {
  const whole = Math.trunc(minor / 100);
  const frac = String(minor % 100)
    .padStart(2, '0')
    .replace(/0$/, '');
  return frac === '' || frac === '0' ? String(whole) : `${whole}.${frac}`;
}

export function formatValue(kind: PromotionKind, value: number | null): string | null {
  if (value === null) return null;
  return kind.endsWith('_percent') ? `${minorToDecimal(value)} %` : formatMinor(value);
}

export function parseLimit(text: string): number | null | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d{1,10}$/.test(trimmed)) return 'invalid';
  const n = Number(trimmed);
  return n >= 1 && n <= 2_147_483_647 ? n : 'invalid';
}

export function valueError(kind: PromotionKind, value: number | null): string | null {
  return valueProblem(kind, value);
}

// ---- Baku local time (UTC+4, no DST) ------------------------------------------------------------

const BAKU_OFFSET_MS = 4 * 3_600_000;

/** `2026-12-17T09:30` (Baku wall clock) -> ISO instant; null when not a valid local time. */
export function bakuToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const ms = Date.parse(`${local}:00+04:00`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** ISO instant -> `2026-12-17T09:30` on the Baku wall clock, for `datetime-local` inputs. */
export function isoToBaku(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : new Date(ms + BAKU_OFFSET_MS).toISOString().slice(0, 16);
}

/** Coupon code as displayed and typed: upper-case, no surrounding spaces. */
export function displayCode(code: string): string {
  return code.trim().toUpperCase();
}

export function usageText(counted: number, reserved: number, limit: number | null): string {
  const used = counted + reserved;
  return limit === null ? `${used}` : `${used} / ${limit}`;
}
