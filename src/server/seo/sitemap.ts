import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import {
  categories,
  categoryTranslations,
  contentPages,
  contentPageTranslations,
  productTranslations,
  products,
} from '@/db/schema';
import { DEFAULT_LOCALE, isLocale, LOCALES, type Locale } from '@/contracts/locales';
import type { Db } from '../context';
import { absoluteUrl, entityPath, fixedPath, type EntityKind } from './urls';

/** Sitemaps protocol limit per file. */
export const MAX_URLS = 50_000;

/** One logical page: its path per locale (only locales where it exists) and last modification. */
export interface SeoPage {
  readonly paths: Partial<Record<Locale, string>>;
  readonly lastmod: Date | null;
}

/** Indexable storefront routes with a fixed path. */
const STATIC_ROUTES = ['/', '/kataloq', '/hediyye-qutulari', '/hediyye-tap', '/oz-qutunu-yarat'];

/** Seeded informational pages: `content_pages.key` to its fixed route. Custom pages have no route yet. */
const PAGE_ROUTES: Record<string, string> = {
  about: '/haqqimizda',
  privacy: '/mexfilik-siyaseti',
  terms: '/istifade-sertleri',
  returns: '/qaytarma-ve-deyisme',
  delivery: '/catdirilma',
  contact: '/elaqe',
};

const byLocale = (path: (l: Locale) => string): Partial<Record<Locale, string>> =>
  Object.fromEntries(LOCALES.map((l) => [l, path(l)]));

/** Published pages only; reads the database, never the request. */
export async function loadSeoPages(db: Db): Promise<SeoPage[]> {
  const out: SeoPage[] = STATIC_ROUTES.map((r) => ({
    paths: byLocale((l) => fixedPath(r, l)),
    lastmod: null,
  }));

  // Content pages (seeded, keyed). A locale is listed only with a published, indexable translation.
  const pageRows = await db
    .select({
      key: contentPages.key,
      updatedAt: contentPages.updatedAt,
      locale: contentPageTranslations.locale,
    })
    .from(contentPages)
    .innerJoin(contentPageTranslations, eq(contentPageTranslations.pageId, contentPages.id))
    .where(and(eq(contentPages.status, 'published'), eq(contentPageTranslations.noindex, false)));
  const pages = new Map<string, { updatedAt: Date; locales: Locale[] }>();
  for (const r of pageRows) {
    if (!r.key || !PAGE_ROUTES[r.key] || !isLocale(r.locale)) continue;
    const p = pages.get(r.key) ?? { updatedAt: r.updatedAt, locales: [] };
    p.locales.push(r.locale);
    pages.set(r.key, p);
  }
  for (const [key, p] of pages) {
    const route = PAGE_ROUTES[key] ?? '/';
    out.push({
      paths: Object.fromEntries(p.locales.map((l) => [l, fixedPath(route, l)])),
      lastmod: p.updatedAt,
    });
  }

  // Categories: a locale is listed only when the whole ancestor chain is published and translated.
  const cats = await db
    .select({ id: categories.id, parentId: categories.parentId, updatedAt: categories.updatedAt })
    .from(categories)
    .where(eq(categories.status, 'published'));
  const catTr = cats.length
    ? await db
        .select({
          id: categoryTranslations.categoryId,
          locale: categoryTranslations.locale,
          slug: categoryTranslations.slug,
        })
        .from(categoryTranslations)
        .where(
          inArray(
            categoryTranslations.categoryId,
            cats.map((c) => c.id),
          ),
        )
    : [];
  const catById = new Map(cats.map((c) => [c.id, c]));
  const slugOf = (id: string, l: Locale) => catTr.find((t) => t.id === id && t.locale === l)?.slug;
  const chain = (id: string, l: Locale): string[] | null => {
    const slugs: string[] = [];
    let cur: string | null = id;
    for (let i = 0; cur; i++) {
      const node = catById.get(cur);
      const slug = slugOf(cur, l);
      if (!node || !slug || i > 8) return null; // unpublished parent, missing translation, cycle
      slugs.unshift(slug);
      cur = node.parentId;
    }
    return slugs;
  };
  for (const c of cats) {
    const paths: Partial<Record<Locale, string>> = {};
    for (const l of LOCALES) {
      const slugs = chain(c.id, l);
      if (slugs) paths[l] = entityPath('category', l, slugs);
    }
    if (Object.keys(paths).length) out.push({ paths, lastmod: c.updatedAt });
  }

  // Products and gift boxes.
  const prods = await db
    .select({
      id: products.id,
      kind: products.kind,
      updatedAt: products.updatedAt,
      locale: productTranslations.locale,
      slug: productTranslations.slug,
    })
    .from(products)
    .innerJoin(productTranslations, eq(productTranslations.productId, products.id))
    .where(eq(products.status, 'published'));
  const grouped = new Map<string, { updatedAt: Date; paths: Partial<Record<Locale, string>> }>();
  for (const r of prods) {
    if (!isLocale(r.locale)) continue;
    const kind: EntityKind = r.kind === 'gift_box' ? 'giftBox' : 'product';
    const g = grouped.get(r.id) ?? { updatedAt: r.updatedAt, paths: {} };
    g.paths[r.locale] = entityPath(kind, r.locale, [r.slug]);
    grouped.set(r.id, g);
  }
  for (const g of grouped.values()) out.push({ paths: g.paths, lastmod: g.updatedAt });
  return out;
}

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};
export const xmlEscape = (s: string): string => s.replace(/[&<>"']/g, (c) => XML_ESCAPES[c] ?? c);

const link = (hreflang: string, href: string) =>
  `<xhtml:link rel="alternate" hreflang="${hreflang}" href="${xmlEscape(href)}"/>`;

/** Sitemap for one locale: pages that exist in it, each with its hreflang alternates. */
export function renderSitemap(pages: readonly SeoPage[], locale: Locale, origin: string): string {
  const urls: string[] = [];
  for (const p of pages) {
    const own = p.paths[locale];
    if (!own) continue;
    const links: string[] = [];
    const existing = LOCALES.filter((l) => p.paths[l]);
    if (existing.length > 1) {
      for (const l of existing) links.push(link(l, absoluteUrl(origin, p.paths[l] ?? '')));
      const def = p.paths[DEFAULT_LOCALE];
      if (def) links.push(link('x-default', absoluteUrl(origin, def)));
    }
    const lastmod = p.lastmod ? `<lastmod>${p.lastmod.toISOString()}</lastmod>` : '';
    urls.push(
      `<url><loc>${xmlEscape(absoluteUrl(origin, own))}</loc>${lastmod}${links.join('')}</url>`,
    );
    if (urls.length >= MAX_URLS) break;
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">' +
    urls.join('') +
    '</urlset>'
  );
}

export function renderSitemapIndex(origin: string, now: Date): string {
  const items = LOCALES.map(
    (l) =>
      `<sitemap><loc>${xmlEscape(absoluteUrl(origin, `/sitemap-${l}.xml`))}</loc><lastmod>${now.toISOString()}</lastmod></sitemap>`,
  );
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    items.join('') +
    '</sitemapindex>'
  );
}

const XML_HEADERS = {
  'content-type': 'application/xml; charset=utf-8',
  'cache-control': 'public, max-age=0, s-maxage=3600',
} as const;

/** Route handlers for the three sitemap files; the origin comes from config, never the request. */
export function createSitemapRoutes(deps: {
  origin: () => string;
  db: () => Promise<Db>;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());
  const forLocale = (l: Locale) => async (): Promise<Response> =>
    new Response(renderSitemap(await loadSeoPages(await deps.db()), l, deps.origin()), {
      headers: XML_HEADERS,
    });
  return {
    index: (): Promise<Response> =>
      Promise.resolve(
        new Response(renderSitemapIndex(deps.origin(), now()), { headers: XML_HEADERS }),
      ),
    az: forLocale('az'),
    en: forLocale('en'),
  };
}
