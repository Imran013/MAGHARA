import 'server-only';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { ListingView } from '@/components/storefront/ListingView';
import { LOCALES, type Locale } from '@/contracts/locales';
import { jsonLdScript } from '@/server/shared';
import { minorToManat } from './params';
import { resolveListing } from './listing';

export interface ListingRouteProps {
  params: Promise<{ locale: string; slug?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Stable string for the request-scoped cache: repeated keys keep their order. */
function queryKey(sp: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    for (const item of v === undefined ? [] : typeof v === 'string' ? [v] : v) q.append(k, item);
  }
  return q.toString();
}

/** `/kataloq/...` is az only and `/en/catalog/...` is en only; the other pair does not exist. */
function localeMatches(locale: Locale, folder: 'az' | 'en'): boolean {
  return locale === folder;
}

async function load(props: ListingRouteProps, folder: 'az' | 'en') {
  const { locale, slug } = await props.params;
  if (!hasLocale(LOCALES, locale)) notFound();
  const slugs = slug ?? [];
  // The rewritten root (`/en/catalog`) arrives in the az folder; only nested paths pin the folder.
  if (slugs.length > 0 && !localeMatches(locale, folder)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'listing' });
  const key = queryKey(await props.searchParams);
  const result = await resolveListing(locale, slugs, key, t('home'), t('rootTitle'));
  return { locale, slugs, t, result };
}

export async function listingMetadata(
  props: ListingRouteProps,
  folder: 'az' | 'en',
): Promise<Metadata> {
  const { result, t } = await load(props, folder);
  if (result.kind === 'not-found' || result.kind === 'redirect') return {};
  const { model } = result;
  const name = model.title ?? t('rootTitle');
  return {
    title: name,
    description: model.title
      ? t('metaCategoryDescription', { name: model.title })
      : t('metaDescription'),
    robots: model.seo.noindex ? { index: false, follow: true } : { index: true, follow: true },
    alternates: {
      canonical: model.seo.canonical,
      ...(model.seo.languages ? { languages: model.seo.languages } : {}),
    },
  };
}

export async function ListingPage(props: ListingRouteProps & { folder: 'az' | 'en' }) {
  const { locale, result, t } = await load(props, props.folder);
  if (result.kind === 'not-found') notFound();
  if (result.kind === 'redirect') redirect(result.to);
  const { model } = result;
  const ok = result.kind === 'ok' ? result.model : null;
  const title = model.title ?? t('rootTitle');
  return (
    <StorefrontShell locale={locale} targets={model.targets}>
      {model.seo.jsonLd ? <script {...jsonLdScript(model.seo.jsonLd)} /> : null}
      <ListingView
        state={model.state}
        basePath={model.basePath}
        crumbs={model.crumbs}
        title={title}
        lead={model.slugs.length === 0 ? t('lead') : null}
        subcategories={model.subcategories}
        popular={model.subcategories.slice(0, 3)}
        data={
          ok
            ? {
                cards: ok.cards,
                total: ok.total,
                pages: ok.pages,
                brands: ok.brands?.values ?? [],
                rangeMin: ok.price?.min ? minorToManat(ok.price.min.amountMinor) : null,
                rangeMax: ok.price?.max ? minorToManat(ok.price.max.amountMinor) : null,
              }
            : null
        }
      />
    </StorefrontShell>
  );
}
