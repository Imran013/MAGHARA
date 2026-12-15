import 'server-only';
import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { BoxView } from '@/components/storefront/BoxView';
import { BoxesView } from '@/components/storefront/BoxesView';
import { LOCALES, type Locale } from '@/contracts/locales';
import type { PublicBoxDetail, PublicBoxItem, PublicBoxList } from '@/contracts/storefront-boxes';
import { getPathname } from '@/i18n/navigation';
import { createPublicBoxRoutes } from '@/lib/storefront-boxes';
import { getConfig } from '@/server/config';
import { formatMoney, jsonLdScript } from '@/server/shared';
import { BOX_PAGE_SIZE, boxHref, boxJsonLd, parseBoxPages, toBoxCard, toBoxModel } from './boxes';
import { productBase } from './listing';

export interface BoxesRouteProps {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export interface BoxRouteProps {
  params: Promise<{ locale: string; slug: string }>;
}

type Handler = (request: Request, ctx: { params: Promise<{ slug: string }> }) => Promise<Response>;
let routes: ReturnType<typeof createPublicBoxRoutes> | undefined;

// In-process calls of `GET /api/v1/gift-boxes[/{slug}]`: same visibility, slug-redirect and cursor rules.
async function call(path: string, query: URLSearchParams, slug = ''): Promise<Response> {
  routes ??= createPublicBoxRoutes();
  const origin = new URL(getConfig().APP_ORIGIN);
  const url = new URL(`${path}?${query.toString()}`, origin);
  const handler = (slug === '' ? routes.boxesList : routes.boxGet) as unknown as Handler;
  return handler(new Request(url, { headers: { host: origin.host } }), {
    params: Promise.resolve({ slug }),
  });
}

export class BoxesUnavailableError extends Error {}

/** `pages` list pages walked through signed cursors from the first page. */
const loadList = cache(async (locale: Locale, pages: number) => {
  const items: PublicBoxItem[] = [];
  let total = 0;
  let more = false;
  let cursor: string | null = null;
  for (let n = 1; n <= pages; n++) {
    const q = new URLSearchParams({ locale, limit: String(BOX_PAGE_SIZE) });
    if (cursor) q.set('cursor', cursor);
    const res = await call('/api/v1/gift-boxes', q);
    if (!res.ok) throw new BoxesUnavailableError(`gift-boxes ${res.status}`);
    const page = (await res.json()) as PublicBoxList;
    if (n === 1) total = page.total ?? page.items.length;
    items.push(...page.items);
    cursor = page.nextCursor;
    more = cursor !== null;
    if (cursor === null) break;
  }
  return { items, total, more };
});

type Outcome =
  { kind: 'ok'; box: PublicBoxDetail } | { kind: 'redirect'; slug: string } | { kind: 'not-found' };

const loadBox = cache(async (locale: Locale, slug: string): Promise<Outcome> => {
  const res = await call(
    `/api/v1/gift-boxes/${encodeURIComponent(slug)}`,
    new URLSearchParams({ locale }),
    slug,
  );
  if (res.status === 301) {
    const next = res.headers.get('location')?.split('?')[0]?.split('/').pop();
    return next ? { kind: 'redirect', slug: decodeURIComponent(next) } : { kind: 'not-found' };
  }
  if (res.status === 404 || res.status === 400) return { kind: 'not-found' };
  if (!res.ok) throw new BoxesUnavailableError(`gift-box ${res.status}`);
  return { kind: 'ok', box: (await res.json()) as PublicBoxDetail };
});

const absolute = (path: string) => new URL(path, getConfig().APP_ORIGIN).toString();
const basePath = (locale: Locale) => getPathname({ href: '/hediyye-qutulari', locale });
/** Box detail folders: `/hediyye-qutulari/{slug}` (az) and `/en/gift-boxes/{slug}` (en). */
const boxBase = (locale: Locale) => (locale === 'en' ? '/en/gift-boxes' : '/hediyye-qutulari');
const fmtOf = (locale: Locale) => (m: { amountMinor: number }) =>
  formatMoney({ amountMinor: m.amountMinor, currency: 'AZN' }, locale);

async function load(props: BoxesRouteProps) {
  const { locale } = await props.params;
  if (!hasLocale(LOCALES, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'boxes' });
  const home = (await getTranslations({ locale, namespace: 'listing' }))('home');
  const pages = parseBoxPages((await props.searchParams)?.['pages']);
  return { locale, t, home, pages };
}

/**
 * The English index is not indexable and its canonical is the az page (as on product pages).
 * Every `?pages=` state canonicalises to the bare index.
 */
export async function boxesMetadata(props: BoxesRouteProps): Promise<Metadata> {
  const { locale, t } = await load(props);
  const english = locale === 'en';
  return {
    title: t('title'),
    description: t('metaDescription'),
    robots: english ? { index: false, follow: true } : { index: true, follow: true },
    alternates: { canonical: absolute(basePath('az')) },
  };
}

export async function BoxesPage(props: BoxesRouteProps) {
  const { locale, t, home, pages } = await load(props);
  const list = await loadList(locale, pages);
  const itemsLabel = (count: number) => t('items', { count });
  const base = basePath(locale);
  return (
    <StorefrontShell
      locale={locale}
      targets={{ az: basePath('az'), en: basePath('en') } as Record<Locale, string>}
    >
      <BoxesView
        cards={list.items.map((b) =>
          toBoxCard(b, { fmt: fmtOf(locale), base: boxBase(locale), itemsLabel }),
        )}
        total={list.total}
        crumbs={[
          { name: home, href: locale === 'en' ? '/en' : '/' },
          { name: t('title'), href: base },
        ]}
        catalogHref={getPathname({ href: '/kataloq', locale })}
        moreHref={list.more ? `${base}?pages=${pages + 1}` : null}
      />
    </StorefrontShell>
  );
}

function guard(locale: string, folder: 'az' | 'en'): Locale {
  if (!hasLocale(LOCALES, locale) || locale !== folder) notFound();
  setRequestLocale(locale);
  return locale;
}

const resolve = cache(async (locale: Locale, slug: string) => {
  const t = await getTranslations({ locale, namespace: 'boxes' });
  const l = await getTranslations({ locale, namespace: 'listing' });
  const outcome = await loadBox(locale, slug);
  if (outcome.kind === 'not-found') notFound();
  if (outcome.kind === 'redirect') permanentRedirect(boxHref(boxBase(locale), outcome.slug));
  const b = (outcome as { kind: 'ok'; box: PublicBoxDetail }).box;
  const model = toBoxModel(b, {
    fmt: fmtOf(locale),
    productBase: productBase(locale),
    homeCrumb: { name: l('home'), href: locale === 'en' ? '/en' : '/' },
    boxesCrumb: { name: t('title'), href: basePath(locale) },
  });
  // English page whose text is the az fallback: not indexable, canonical is the az page. The API
  // returns no alternates, so a counterpart URL is only known when both locales share the slug.
  const fallback = locale === 'en' && b.contentLocale !== 'en';
  const url = absolute(boxHref(boxBase(fallback ? 'az' : locale), b.slug));
  const targets = {
    az: locale === 'az' || fallback ? boxHref(boxBase('az'), b.slug) : basePath('az'),
    en: locale === 'en' ? boxHref(boxBase('en'), b.slug) : basePath('en'),
  } as Record<Locale, string>;
  return { t, b, model, fallback, url, targets };
});

export async function boxMetadata(props: BoxRouteProps, folder: 'az' | 'en'): Promise<Metadata> {
  const params = await props.params;
  const locale = guard(params.locale, folder);
  const { t, b, fallback, url } = await resolve(locale, params.slug);
  const description =
    b.seoDescription ??
    (b.description ? b.description.replace(/\s+/g, ' ').trim().slice(0, 155) : null) ??
    t('detailMetaDescription', { name: b.name });
  return {
    title: b.seoTitle ?? b.name,
    description,
    robots: fallback ? { index: false, follow: true } : { index: true, follow: true },
    alternates: { canonical: url },
  };
}

export async function BoxPage(props: BoxRouteProps & { folder: 'az' | 'en' }) {
  const params = await props.params;
  const locale = guard(params.locale, props.folder);
  const { b, model, targets, url } = await resolve(locale, params.slug);
  const ld = boxJsonLd(b, model, { url, absolute });
  return (
    <StorefrontShell locale={locale} targets={targets}>
      {ld.map((d, i) => (
        <script key={i} {...jsonLdScript(d)} />
      ))}
      <BoxView model={model} />
    </StorefrontShell>
  );
}
