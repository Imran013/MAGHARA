import type {
  BuilderPackagingList,
  BuilderValidation,
  ValidateBody,
} from '@/contracts/box-builder';
import type {
  BrandFacet,
  PriceFacet,
  PublicCategoryTree,
  PublicProductDetail,
  PublicProductList,
} from '@/contracts/catalog-public';
import type { Locale } from '@/contracts/locales';

export class ApiError extends Error {
  constructor(readonly status: number) {
    super(`api ${status}`);
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    headers: { accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) throw new ApiError(res.status);
  return (await res.json()) as T;
}

export const loadPackaging = (locale: Locale, signal?: AbortSignal) =>
  get<BuilderPackagingList>(`/api/v1/box-builder/packaging?locale=${locale}`, signal);

export const loadCategories = (locale: Locale, signal?: AbortSignal) =>
  get<PublicCategoryTree>(`/api/v1/categories?boxEligible=true&locale=${locale}`, signal);

export const loadProductDetail = (locale: Locale, slug: string, signal?: AbortSignal) =>
  get<PublicProductDetail>(`/api/v1/products/${encodeURIComponent(slug)}?locale=${locale}`, signal);

export interface PickerFilters {
  readonly category: string | null;
  readonly brand: readonly string[];
  readonly priceMin: number | null;
  readonly priceMax: number | null;
}

export const PICKER_PAGE_SIZE = 12;

export function productsUrl(locale: Locale, f: PickerFilters, cursor: string | null): string {
  const q = new URLSearchParams({
    locale,
    kind: 'standard',
    boxEligible: 'true',
    inStock: 'true',
    limit: String(PICKER_PAGE_SIZE),
  });
  if (f.category) q.set('category', f.category);
  for (const b of f.brand) q.append('brand', b);
  if (f.priceMin !== null) q.set('priceMin', String(f.priceMin));
  if (f.priceMax !== null) q.set('priceMax', String(f.priceMax));
  if (cursor) q.set('cursor', cursor);
  return `/api/v1/products?${q.toString()}`;
}

export const loadProducts = (
  locale: Locale,
  f: PickerFilters,
  cursor: string | null,
  signal?: AbortSignal,
) => get<PublicProductList>(productsUrl(locale, f, cursor), signal);

export const brandFacet = (l: PublicProductList): BrandFacet | null =>
  (l.facets?.find((x) => x.kind === 'brand') as BrandFacet | undefined) ?? null;
export const priceFacet = (l: PublicProductList): PriceFacet | null =>
  (l.facets?.find((x) => x.kind === 'price') as PriceFacet | undefined) ?? null;

export async function validateBox(
  body: ValidateBody,
  signal?: AbortSignal,
): Promise<BuilderValidation> {
  const res = await fetch('/api/v1/box-builder/validate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) throw new ApiError(res.status);
  return (await res.json()) as BuilderValidation;
}
