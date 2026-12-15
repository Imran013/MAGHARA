import 'server-only';
import { cache } from 'react';
import type { PublicCategoryNode } from '@/contracts/catalog-public';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '@/contracts/locales';
import { getPathname } from '@/i18n/navigation';
import { getConfig } from '@/server/config';
import { formatMoney } from '@/server/shared';
import { toCard, type CardView } from './cards';
import { joinPath, pathById, resolvePath } from './categories';
import { loadCategoryTree, loadListing, type ListingPage } from './data';
import {
  isRefined,
  pageCount,
  parseListingParams,
  stateQuery,
  type ListingState,
  type RawParams,
} from './params';

export interface Crumb {
  readonly name: string;
  readonly href: string;
}

export interface ListingModel {
  readonly locale: Locale;
  readonly state: ListingState;
  readonly basePath: string;
  readonly slugs: readonly string[];
  readonly crumbs: readonly Crumb[];
  readonly title: string | null;
  readonly subcategories: readonly Crumb[];
  readonly cards: readonly CardView[];
  readonly total: number;
  readonly pages: number;
  readonly brands: ListingPage['brands'];
  readonly price: ListingPage['price'];
  readonly unfilteredHref: string;
  /** Hrefs of both locale versions of this page (no query), for the language switcher. */
  readonly targets: Record<Locale, string>;
  readonly seo: {
    readonly noindex: boolean;
    readonly canonical: string;
    readonly languages: Record<string, string> | null;
    readonly jsonLd: unknown;
  };
}

export type ListingResult =
  | { kind: 'ok'; model: ListingModel }
  | { kind: 'error'; model: Omit<ListingModel, 'cards' | 'total' | 'pages' | 'brands' | 'price'> }
  | { kind: 'not-found' }
  | { kind: 'redirect'; to: string };

const catalogBase = (locale: Locale) => getPathname({ href: '/kataloq', locale });
export const productBase = (locale: Locale) => (locale === 'en' ? '/en/product' : '/mehsul');
const absolute = (path: string) => new URL(path, getConfig().APP_ORIGIN).toString();

function crumbsOf(path: readonly PublicCategoryNode[], base: string): Crumb[] {
  return path.map((n, i) => ({
    name: n.name,
    href: joinPath(
      base,
      path.slice(0, i + 1).map((p) => p.slug),
    ),
  }));
}

/** One resolved listing per request (metadata and page share it). */
export const resolveListing = cache(
  async (
    locale: Locale,
    slugs: readonly string[],
    rawKey: string,
    homeLabel: string,
    catalogLabel: string,
  ): Promise<ListingResult> => {
    const raw = Object.fromEntries(new URLSearchParams(rawKey).entries()) as RawParams;
    const multi = new URLSearchParams(rawKey).getAll('brand');
    const state = parseListingParams({ ...raw, brand: multi.length > 0 ? multi : undefined });
    const base = catalogBase(locale);
    const other: Locale = locale === 'az' ? 'en' : 'az';

    let tree;
    try {
      tree = await loadCategoryTree(locale);
    } catch {
      const own = joinPath(base, slugs);
      const crumbs = [
        { name: homeLabel, href: locale === 'en' ? '/en' : '/' },
        { name: catalogLabel, href: base },
      ];
      return {
        kind: 'error',
        model: {
          locale,
          state,
          basePath: own,
          slugs,
          crumbs,
          title: null,
          subcategories: [],
          unfilteredHref: own,
          targets: { az: catalogBase('az'), en: catalogBase('en') },
          seo: { noindex: true, canonical: absolute(own), languages: null, jsonLd: null },
        },
      };
    }
    const path = resolvePath(tree.items, slugs);
    if (!path) return { kind: 'not-found' };
    const category = path[path.length - 1];
    const catSlug = category?.slug;

    // Other-locale URL of the same category (by id; same slugs when no translation exists).
    let otherSlugs: string[] = [];
    let hasOther = true;
    if (category) {
      try {
        const otherTree = await loadCategoryTree(other);
        const op = pathById(otherTree.items, category.id);
        otherSlugs = op ? op.map((n) => n.slug) : [];
        hasOther = op !== null;
        const en = locale === 'en' ? category : op?.[op.length - 1];
        if (en && en.contentLocale !== 'en') hasOther = false;
      } catch {
        hasOther = false;
      }
    }
    const targets = {
      az: joinPath(catalogBase('az'), locale === 'az' ? slugs : otherSlugs),
      en: joinPath(catalogBase('en'), locale === 'en' ? slugs : otherSlugs),
    } as Record<Locale, string>;
    if (category && !hasOther) targets[other] = catalogBase(other);

    const fallbackText =
      locale === 'en' && category !== undefined && category.contentLocale !== 'en';
    const own = joinPath(base, slugs);
    const crumbs: Crumb[] = [
      { name: homeLabel, href: locale === 'en' ? '/en' : '/' },
      { name: catalogLabel, href: base },
      ...crumbsOf(path, base),
    ];
    const ldItems = crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: absolute(c.href),
    }));
    const common = {
      locale,
      state,
      basePath: own,
      slugs,
      crumbs,
      title: category?.name ?? null,
      unfilteredHref: own,
      targets,
      seo: {
        noindex: isRefined(state) || fallbackText,
        canonical: fallbackText
          ? absolute(joinPath(catalogBase('az'), otherSlugs.length > 0 ? otherSlugs : slugs))
          : absolute(own),
        languages:
          fallbackText || (category && !hasOther)
            ? null
            : Object.fromEntries([
                ...LOCALES.map((l) => [l, absolute(targets[l])] as const),
                ['x-default', absolute(targets[DEFAULT_LOCALE])] as const,
              ]),
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: ldItems,
        },
      },
    };
    // Subcategory links are children of the current node: each is `<current path>/<child slug>`.
    const subs = (category ? category.children : tree.items).map((n) => ({
      name: n.name,
      href: joinPath(base, [...slugs, n.slug]),
    }));
    const model = { ...common, subcategories: subs };

    let outcome;
    try {
      outcome = await loadListing(locale, catSlug, JSON.stringify(state));
    } catch {
      return { kind: 'error', model };
    }
    if (outcome.kind === 'not-found') return { kind: 'not-found' };
    if (outcome.kind === 'out-of-range') {
      return {
        kind: 'redirect',
        to: `${own}${stateQuery({ ...state, page: outcome.lastPage })}`,
      };
    }
    const { list, total, brands, price } = outcome.page;
    const fmt = (m: { amountMinor: number }) =>
      formatMoney({ amountMinor: m.amountMinor, currency: 'AZN' }, locale);
    return {
      kind: 'ok',
      model: {
        ...model,
        cards: list.items.map((p) => toCard(p, { locale, fmt, productBase: productBase(locale) })),
        total,
        pages: pageCount(total),
        brands,
        price,
      },
    };
  },
);
