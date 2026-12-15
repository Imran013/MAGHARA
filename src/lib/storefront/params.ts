// Listing URL state (MG-137). Pure and framework-free: the URL is the single source of truth for
// sort, brand, price, stock and page. Prices in the URL are whole or two-decimal manat; the API wants qepik.
import { MAX_BRANDS, SLUG_RULE, type PublicSort } from '@/contracts/catalog-public';

export const PAGE_SIZE = 24;
export const MAX_PAGE = 200;
export const SORT_KEYS = ['recommended', 'price-asc', 'price-desc', 'newest'] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export interface ListingState {
  readonly sort: SortKey;
  readonly brand: readonly string[];
  /** Qepik. */
  readonly priceMin: number | null;
  readonly priceMax: number | null;
  readonly inStock: boolean;
  readonly page: number;
}

export const EMPTY_STATE: ListingState = {
  sort: 'recommended',
  brand: [],
  priceMin: null,
  priceMax: null,
  inStock: false,
  page: 1,
};

export type RawParams = Readonly<Record<string, string | readonly string[] | undefined>>;

const first = (v: string | readonly string[] | undefined): string | undefined =>
  typeof v === 'string' ? v : v?.[0];

const all = (v: string | readonly string[] | undefined): string[] =>
  v === undefined ? [] : typeof v === 'string' ? [v] : [...v];

/** `20`, `20.5`, `20,50` to qepik; anything else (negative, text, too many decimals, huge) is dropped. */
export function manatToMinor(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(raw.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0);
}

/** Qepik to the URL/input form: `20`, `20.5`. */
export function minorToManat(minor: number): string {
  const whole = Math.trunc(minor / 100);
  const frac = minor % 100;
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}`;
}

export function parseListingParams(raw: RawParams): ListingState {
  const sortRaw = first(raw['sort']);
  const sort = (SORT_KEYS as readonly string[]).includes(sortRaw ?? '')
    ? (sortRaw as SortKey)
    : 'recommended';
  const brand = [...new Set(all(raw['brand']).filter((b) => SLUG_RULE.test(b)))]
    .sort()
    .slice(0, MAX_BRANDS);
  let priceMin = manatToMinor(first(raw['priceMin']));
  let priceMax = manatToMinor(first(raw['priceMax']));
  if (priceMin !== null && priceMax !== null && priceMin > priceMax) {
    [priceMin, priceMax] = [priceMax, priceMin];
  }
  const pageRaw = /^\d{1,4}$/.test(first(raw['page']) ?? '') ? Number(first(raw['page'])) : 1;
  return {
    sort,
    brand,
    priceMin,
    priceMax,
    inStock: first(raw['inStock']) === 'true',
    page: Math.min(Math.max(pageRaw, 1), MAX_PAGE),
  };
}

/** The API has no separate "recommended" order: it is the `position` alias of newest (see report). */
export function toApiSort(sort: SortKey): PublicSort {
  switch (sort) {
    case 'price-asc':
      return 'price';
    case 'price-desc':
      return '-price';
    case 'newest':
      return 'newest';
    default:
      return 'position';
  }
}

/** True when the state narrows, reorders or pages the unfiltered category (drives `noindex`). */
export function isRefined(s: ListingState): boolean {
  return (
    s.sort !== 'recommended' ||
    s.brand.length > 0 ||
    s.priceMin !== null ||
    s.priceMax !== null ||
    s.inStock ||
    s.page > 1
  );
}

/** Filters only (sort and page excluded): what the chips row and "clear all" act on. */
export function hasFilters(s: ListingState): boolean {
  return s.brand.length > 0 || s.priceMin !== null || s.priceMax !== null || s.inStock;
}

/** Query string for a state, stable order, defaults omitted. Empty string when nothing is set. */
export function stateQuery(s: ListingState): string {
  const p = new URLSearchParams();
  if (s.sort !== 'recommended') p.set('sort', s.sort);
  for (const b of s.brand) p.append('brand', b);
  if (s.priceMin !== null) p.set('priceMin', minorToManat(s.priceMin));
  if (s.priceMax !== null) p.set('priceMax', minorToManat(s.priceMax));
  if (s.inStock) p.set('inStock', 'true');
  if (s.page > 1) p.set('page', String(s.page));
  const q = p.toString();
  return q === '' ? '' : `?${q}`;
}

/** Changing sort or any filter resets the page; changing only the page keeps everything else. */
export function withState(base: string, s: ListingState, patch: Partial<ListingState>): string {
  const resets = Object.keys(patch).some((k) => k !== 'page');
  const next: ListingState = {
    ...s,
    ...patch,
    ...(resets && !('page' in patch) ? { page: 1 } : {}),
  };
  return `${base}${stateQuery(next)}`;
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

/** Numbered pager entries: first, last, current and two neighbours; `null` marks a gap. */
export function pageWindow(current: number, last: number): (number | null)[] {
  const keep = new Set<number>([1, last, current, current - 1, current + 1]);
  const nums = [...keep].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);
  const out: (number | null)[] = [];
  nums.forEach((n, i) => {
    const prev = nums[i - 1];
    if (prev !== undefined && n - prev > 1) out.push(null);
    out.push(n);
  });
  return out;
}
