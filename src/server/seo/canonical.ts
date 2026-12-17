import 'server-only';
/**
 * Canonical and robots rules for listings. Only the path identifies a page: filter, sort, paging,
 * search and tracking parameters never reach a canonical URL.
 */

/** Query parameters that narrow, reorder, page or search a listing (see lib/storefront/params). */
export const FILTER_PARAMS = [
  'sort',
  'brand',
  'priceMin',
  'priceMax',
  'inStock',
  'page',
  'q',
] as const;

const TRACKING = /^(utm_[a-z0-9_]+|gclid|fbclid|msclkid|yclid|mc_cid|mc_eid|ref|_ga|igshid)$/i;

/** Canonical URL: the path of `pathOrUrl` on the configured origin, query and hash dropped. */
export function canonicalUrl(pathOrUrl: string, origin: string): string {
  const u = new URL(pathOrUrl, origin);
  return new URL(u.pathname, origin).toString();
}

/** True when any filter/sort/search param is present (such listings are `noindex,follow`). */
export function isRefinedQuery(params: URLSearchParams | Record<string, unknown>): boolean {
  const keys = params instanceof URLSearchParams ? [...params.keys()] : Object.keys(params);
  return keys.some((k) => (FILTER_PARAMS as readonly string[]).includes(k));
}

/** Query with tracking parameters removed (for internal links); filters are kept. */
export function stripTracking(params: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of params) if (!TRACKING.test(k)) out.append(k, v);
  return out;
}

export interface RobotsMeta {
  readonly index: boolean;
  readonly follow: true;
}

/** Search-result and filtered listings are not indexed but their links are followed. */
export function listingRobots(params: URLSearchParams | Record<string, unknown>): RobotsMeta {
  return { index: !isRefinedQuery(params), follow: true };
}
