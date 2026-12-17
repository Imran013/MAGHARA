import 'server-only';
import { absoluteUrl } from './urls';

/** Private, transactional or non-content routes, in both locales. */
export const DISALLOWED_PATHS = [
  '/admin',
  '/api',
  '/sebet',
  '/en/cart',
  '/sifaris',
  '/en/checkout',
  '/hesab',
  '/en/hesab',
  '/odenis',
  '/en/odenis',
  '/sifaris-axtar',
  '/en/sifaris-axtar',
] as const;

/** Faceted/sort/search parameters: crawlers never need those URLs. */
export const DISALLOWED_PARAMS = ['sort', 'brand', 'priceMin', 'priceMax', 'inStock', 'page', 'q'];

export interface RobotsRules {
  rules: { userAgent: string; allow?: string; disallow: string[] };
  sitemap?: string;
}

/** Admin host gets a full disallow and no sitemap; the storefront gets the path/param rules. */
export function buildRobots(opts: { origin: string; admin: boolean }): RobotsRules {
  if (opts.admin) return { rules: { userAgent: '*', disallow: ['/'] } };
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [...DISALLOWED_PATHS, ...DISALLOWED_PARAMS.map((p) => `/*?*${p}=`)],
    },
    sitemap: absoluteUrl(opts.origin, '/sitemap.xml'),
  };
}
