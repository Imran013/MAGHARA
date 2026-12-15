import 'server-only';
import { cache } from 'react';
import type {
  BrandFacet,
  PriceFacet,
  PublicCategoryTree,
  PublicProductList,
} from '@/contracts/catalog-public';
import type { Locale } from '@/contracts/locales';
import { createPublicCatalogRoutes } from '@/server/catalog-public';
import { getConfig } from '@/server/config';
import { PAGE_SIZE, toApiSort, type ListingState } from './params';

// The public catalog route handlers are called in-process (no HTTP hop): same validation, visibility
// and cursor rules as `GET /api/v1/products` and `/categories`. Deep imports of the server module are
// lint-banned, so the entry's route handlers are the contract.
let routes: ReturnType<typeof createPublicCatalogRoutes> | undefined;
const api = () => (routes ??= createPublicCatalogRoutes());

type Handler = (request: Request, ctx: never) => Promise<Response>;

async function call(handler: Handler, path: string, query: URLSearchParams): Promise<Response> {
  const origin = new URL(getConfig().APP_ORIGIN);
  const url = new URL(`${path}?${query.toString()}`, origin);
  return handler(new Request(url, { headers: { host: origin.host } }), undefined as never);
}

export class CatalogUnavailableError extends Error {}

export const loadCategoryTree = cache(async (locale: Locale): Promise<PublicCategoryTree> => {
  const res = await call(
    api().categoriesList as Handler,
    '/api/v1/categories',
    new URLSearchParams({ locale }),
  );
  if (!res.ok) throw new CatalogUnavailableError(`categories ${res.status}`);
  return (await res.json()) as PublicCategoryTree;
});

export interface ListingPage {
  readonly list: PublicProductList;
  readonly total: number;
  readonly brands: BrandFacet | null;
  readonly price: PriceFacet | null;
}

export type ListingOutcome =
  | { kind: 'ok'; page: ListingPage }
  | { kind: 'not-found' }
  | { kind: 'out-of-range'; lastPage: number };

function productQuery(
  locale: Locale,
  category: string | undefined,
  s: ListingState,
  cursor?: string,
): URLSearchParams {
  const q = new URLSearchParams({
    locale,
    kind: 'standard',
    sort: toApiSort(s.sort),
    limit: String(PAGE_SIZE),
  });
  if (category) q.set('category', category);
  for (const b of s.brand) q.append('brand', b);
  if (s.priceMin !== null) q.set('priceMin', String(s.priceMin));
  if (s.priceMax !== null) q.set('priceMax', String(s.priceMax));
  if (s.inStock) q.set('inStock', 'true');
  if (cursor) q.set('cursor', cursor);
  return q;
}

async function fetchList(q: URLSearchParams): Promise<Response> {
  return call(api().productsList as Handler, '/api/v1/products', q);
}

/**
 * One page of the listing. The API is keyset-only (no offset), so page N walks N-1 signed cursors
 * from the first page; the first page also carries `total` and the facets.
 */
export const loadListing = cache(
  async (
    locale: Locale,
    category: string | undefined,
    stateJson: string,
  ): Promise<ListingOutcome> => {
    const s = JSON.parse(stateJson) as ListingState;
    const firstRes = await fetchList(productQuery(locale, category, s));
    if (firstRes.status === 404) return { kind: 'not-found' };
    if (!firstRes.ok) throw new CatalogUnavailableError(`products ${firstRes.status}`);
    const first = (await firstRes.json()) as PublicProductList;
    const total = first.total ?? 0;
    const last = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (s.page > last) return { kind: 'out-of-range', lastPage: last };
    let list = first;
    for (let n = 2; n <= s.page; n++) {
      if (!list.nextCursor) return { kind: 'out-of-range', lastPage: n - 1 };
      const res = await fetchList(productQuery(locale, category, s, list.nextCursor));
      if (!res.ok) throw new CatalogUnavailableError(`products ${res.status}`);
      list = (await res.json()) as PublicProductList;
    }
    const brands = first.facets?.find((f): f is BrandFacet => f.kind === 'brand') ?? null;
    const price = first.facets?.find((f): f is PriceFacet => f.kind === 'price') ?? null;
    return { kind: 'ok', page: { list, total, brands, price } };
  },
);
