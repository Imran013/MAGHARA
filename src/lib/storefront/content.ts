import 'server-only';
import { cache } from 'react';
import type { PublicCategoryNode } from '@/contracts/catalog-public';
import type {
  ContactSettings,
  PublicHomeView,
  PublicNavTarget,
  PublicNavigationView,
  PublicPageView,
} from '@/contracts/content';
import type { Locale } from '@/contracts/locales';
import { createPublicContentRoutes } from '@/server/content';
import { getConfig } from '@/server/config';
import { formatMoney } from '@/server/shared';
import { toCard, type CardView } from './cards';
import { loadCategoryTree, loadListing } from './data';
import { productBase } from './listing';
import { parseListingParams } from './params';

// The public content route handlers are called in-process (no HTTP hop), exactly like the catalog:
// same validation, visibility and scheduling rules as `GET /api/v1/content/**`. Next cache tags apply
// to `fetch` only; these pages are `force-dynamic`, so freshness comes from the database read itself.
let routes: ReturnType<typeof createPublicContentRoutes> | undefined;
const api = () => (routes ??= createPublicContentRoutes());

type Handler = (
  request: Request,
  ctx: { params?: Promise<Record<string, string>> },
) => Promise<Response>;

async function call(
  handler: Handler,
  path: string,
  locale: Locale,
  params?: Record<string, string>,
): Promise<Response> {
  const origin = new URL(getConfig().APP_ORIGIN);
  const url = new URL(`${path}?locale=${locale}`, origin);
  return handler(new Request(url, { headers: { host: origin.host } }), {
    ...(params ? { params: Promise.resolve(params) } : {}),
  });
}

/** Never throws: an unavailable content API must not take the storefront shell down. */
async function safeJson<T>(run: () => Promise<Response>): Promise<T | null> {
  try {
    const res = await run();
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const loadHome = cache((locale: Locale): Promise<PublicHomeView | null> =>
  safeJson(() => call(api().home as Handler, '/api/v1/content/home', locale)),
);

export const loadNavigation = cache((locale: Locale): Promise<PublicNavigationView | null> =>
  safeJson(() => call(api().navigation as Handler, '/api/v1/content/navigation', locale)),
);

export const loadContact = cache((locale: Locale): Promise<ContactSettings | null> =>
  safeJson(() => call(api().contact as Handler, '/api/v1/content/settings/contact', locale)),
);

export type PageOutcome =
  { kind: 'ok'; page: PublicPageView } | { kind: 'missing' } | { kind: 'error' };

/** A published page by slug and locale. `missing` = 404 (unknown, draft or no translation). */
export const loadPage = cache(async (locale: Locale, slug: string): Promise<PageOutcome> => {
  try {
    const res = await call(api().pageGet as Handler, `/api/v1/content/pages/${slug}`, locale, {
      slug,
    });
    if (res.status === 404 || res.status === 400) return { kind: 'missing' };
    if (!res.ok) return { kind: 'error' };
    return { kind: 'ok', page: (await res.json()) as PublicPageView };
  } catch {
    return { kind: 'error' };
  }
});

const PAGE_BASE: Record<Locale, string> = { az: '', en: '/en' };
const CATALOG: Record<Locale, string> = { az: '/kataloq', en: '/en/catalog' };

/** Href of a navigation target (locale prefix included); `external` links open as plain anchors. */
export function navHref(
  target: PublicNavTarget,
  locale: Locale,
): { href: string; external: boolean } {
  if (target.kind === 'page')
    return { href: `${PAGE_BASE[locale]}/${target.slug}`, external: false };
  if (target.kind === 'category') {
    return { href: `${CATALOG[locale]}/${target.slug}`, external: false };
  }
  return { href: target.url, external: !target.url.startsWith('/') };
}

export interface CollectionCards {
  readonly cards: readonly CardView[];
  /** Catalog path the "see all" link points at. */
  readonly href: string;
}

const flatten = (nodes: readonly PublicCategoryNode[]): PublicCategoryNode[] =>
  nodes.flatMap((n) => [n, ...flatten(n.children)]);

/**
 * Cards of a `collection` block. Contract gap: the public product API has no id filter, so
 * `productIds` cannot be honoured; a collection shows the newest products of its category (or of
 * the whole shop). Null means nothing to show (unknown category, API down, no products).
 */
export async function loadCollectionCards(
  locale: Locale,
  categoryId: string | null,
  limit: number,
): Promise<CollectionCards | null> {
  try {
    let slug: string | undefined;
    if (categoryId) {
      const tree = await loadCategoryTree(locale);
      slug = flatten(tree.items).find((n) => n.id === categoryId)?.slug;
      if (!slug) return null;
    }
    const outcome = await loadListing(locale, slug, JSON.stringify(parseListingParams({})));
    if (outcome.kind !== 'ok') return null;
    const fmt = (m: { amountMinor: number }) =>
      formatMoney({ amountMinor: m.amountMinor, currency: 'AZN' }, locale);
    const cards = outcome.page.list.items
      .slice(0, limit)
      .map((p) => toCard(p, { locale, fmt, productBase: productBase(locale) }));
    if (cards.length === 0) return null;
    return { cards, href: slug ? `${CATALOG[locale]}/${slug}` : CATALOG[locale] };
  } catch {
    return null;
  }
}

/** Categories of a category_tiles block in the editor's order; unknown or hidden ids are dropped. */
export async function loadTiles(
  locale: Locale,
  ids: readonly string[],
): Promise<{ id: string; name: string; href: string }[]> {
  try {
    const all = flatten((await loadCategoryTree(locale)).items);
    return ids.flatMap((id) =>
      all
        .filter((n) => n.id === id)
        .map((n) => ({ id: n.id, name: n.name, href: `${CATALOG[locale]}/${n.slug}` })),
    );
  } catch {
    return [];
  }
}
