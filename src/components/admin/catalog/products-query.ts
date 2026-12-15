// URL <-> API query mapping for the products list (docs/design/admin-products.md 2 and 3.1), plus the
// cursor merge for "Daha çox yüklə". Pure: no React, no I/O. Unknown or malformed URL values are
// dropped so a hand-edited URL never produces a 422 from the API.
import {
  PRODUCT_KINDS,
  PRODUCT_SORTS,
  PRODUCT_STATUSES,
  type ProductKind,
  type ProductStatus,
} from '@/contracts/catalog-products';
import { cleanSearch, isUuid } from '../admin-query';
import { PRODUCTS_PATH } from './products-api';

export type ProductSort = (typeof PRODUCT_SORTS)[number];

export const DEFAULT_SORT: ProductSort = '-updatedAt';

export interface ProductFilters {
  q: string;
  status: ProductStatus | null;
  kind: ProductKind | null;
  categoryId: string | null;
  brandId: string | null;
  missingEn: boolean;
  sort: ProductSort;
}

export const EMPTY_FILTERS: ProductFilters = {
  q: '',
  status: null,
  kind: null,
  categoryId: null,
  brandId: null,
  missingEn: false,
  sort: DEFAULT_SORT,
};

function oneOf<T extends string>(allowed: readonly T[], value: string | null): T | null {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

function uuidOrNull(value: string | null): string | null {
  return value !== null && isUuid(value) ? value : null;
}

/** URL search params -> filters. */
export function parseProductFilters(params: { get(key: string): string | null }): ProductFilters {
  return {
    q: cleanSearch(params.get('q') ?? ''),
    status: oneOf(PRODUCT_STATUSES, params.get('status')),
    kind: oneOf(PRODUCT_KINDS, params.get('kind')),
    categoryId: uuidOrNull(params.get('categoryId')),
    brandId: uuidOrNull(params.get('brandId')),
    missingEn: params.get('missingEn') === 'true',
    sort: oneOf(PRODUCT_SORTS, params.get('sort')) ?? DEFAULT_SORT,
  };
}

/** Filter change -> URL updates for `buildSearch` (default and empty values remove the key). */
export function filterUpdates(patch: Partial<ProductFilters>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  if ('q' in patch) out.q = patch.q ? cleanSearch(patch.q) : null;
  if ('status' in patch) out.status = patch.status ?? null;
  if ('kind' in patch) out.kind = patch.kind ?? null;
  if ('categoryId' in patch) out.categoryId = patch.categoryId ?? null;
  if ('brandId' in patch) out.brandId = patch.brandId ?? null;
  if ('missingEn' in patch) out.missingEn = patch.missingEn ? 'true' : null;
  if ('sort' in patch) out.sort = patch.sort && patch.sort !== DEFAULT_SORT ? patch.sort : null;
  return out;
}

/** Number of active filters, not counting the search text or the sort order ("Filtrlər (2)"). */
export function activeFilterCount(filters: ProductFilters): number {
  return (
    [filters.status, filters.kind, filters.categoryId, filters.brandId].filter((v) => v !== null)
      .length + (filters.missingEn ? 1 : 0)
  );
}

/** True when anything narrows the list (search text included). */
export function hasActiveFilters(filters: ProductFilters): boolean {
  return filters.q !== '' || activeFilterCount(filters) > 0;
}

/** API path for a page; the default sort is omitted so the server default applies. */
export function productsListPath(filters: ProductFilters, cursor?: string): string {
  const search = new URLSearchParams();
  if (filters.q) search.set('q', filters.q);
  if (filters.status) search.set('status', filters.status);
  if (filters.kind) search.set('kind', filters.kind);
  if (filters.categoryId) search.set('categoryId', filters.categoryId);
  if (filters.brandId) search.set('brandId', filters.brandId);
  if (filters.missingEn) search.set('missingEn', 'true');
  if (filters.sort !== DEFAULT_SORT) search.set('sort', filters.sort);
  if (cursor) search.set('cursor', cursor);
  const text = search.toString();
  return text === '' ? PRODUCTS_PATH : `${PRODUCTS_PATH}?${text}`;
}

export interface Paged<T extends { id: string }> {
  items: readonly T[];
  nextCursor: string | null;
}

/**
 * Appends the next page. Rows already shown (a product that moved between pages while editing) are
 * not repeated; `nextCursor` is the one of the newest page.
 */
export function mergePage<T extends { id: string }>(
  current: Paged<T>,
  next: Paged<T>,
): { items: T[]; nextCursor: string | null; added: number } {
  const seen = new Set(current.items.map((item) => item.id));
  const fresh = next.items.filter((item) => !seen.has(item.id));
  return {
    items: [...current.items, ...fresh],
    nextCursor: next.nextCursor,
    added: fresh.length,
  };
}
