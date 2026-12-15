import 'server-only';
import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { ProductView } from '@/components/storefront/ProductView';
import type { PublicProductDetail } from '@/contracts/catalog-public';
import { LOCALES, type Locale } from '@/contracts/locales';
import { getPathname } from '@/i18n/navigation';
import { createPublicCatalogRoutes } from '@/server/catalog-public';
import { getConfig } from '@/server/config';
import { formatMoney, jsonLdScript } from '@/server/shared';
import { productBase } from './listing';
import { productHref, productJsonLd, toProductModel } from './product-model';

export interface ProductRouteProps {
  params: Promise<{ locale: string; slug: string }>;
}

type Handler = (request: Request, ctx: { params: Promise<{ slug: string }> }) => Promise<Response>;
let routes: ReturnType<typeof createPublicCatalogRoutes> | undefined;

type Outcome =
  | { kind: 'ok'; product: PublicProductDetail }
  | { kind: 'redirect'; slug: string }
  | { kind: 'not-found' };

// In-process call of `GET /api/v1/products/{slug}`: same visibility, slug-redirect and locale rules.
const loadProduct = cache(async (locale: Locale, slug: string): Promise<Outcome> => {
  routes ??= createPublicCatalogRoutes();
  const origin = new URL(getConfig().APP_ORIGIN);
  const url = new URL(`/api/v1/products/${encodeURIComponent(slug)}?locale=${locale}`, origin);
  const res = await (routes.productGet as unknown as Handler)(
    new Request(url, { headers: { host: origin.host } }),
    { params: Promise.resolve({ slug }) },
  );
  if (res.status === 301) {
    const next = res.headers.get('location')?.split('?')[0]?.split('/').pop();
    return next ? { kind: 'redirect', slug: decodeURIComponent(next) } : { kind: 'not-found' };
  }
  if (res.status === 404 || res.status === 400) return { kind: 'not-found' };
  if (!res.ok) throw new Error(`product ${res.status}`);
  return { kind: 'ok', product: (await res.json()) as PublicProductDetail };
});

const absolute = (path: string) => new URL(path, getConfig().APP_ORIGIN).toString();
const catalogBase = (locale: Locale) => getPathname({ href: '/kataloq', locale });

const resolve = cache(async (locale: Locale, slug: string) => {
  const t = await getTranslations({ locale, namespace: 'product' });
  const l = await getTranslations({ locale, namespace: 'listing' });
  const outcome = await loadProduct(locale, slug);
  if (outcome.kind === 'not-found') notFound();
  if (outcome.kind === 'redirect')
    permanentRedirect(productHref(productBase(locale), outcome.slug));
  const p = (outcome as { kind: 'ok'; product: PublicProductDetail }).product;
  const model = toProductModel(p, {
    fmt: (m) => formatMoney({ amountMinor: m.amountMinor, currency: 'AZN' }, locale),
    catalogBase: catalogBase(locale),
    homeCrumb: { name: l('home'), href: locale === 'en' ? '/en' : '/' },
    catalogCrumb: { name: l('rootTitle'), href: catalogBase(locale) },
    yes: t('yes'),
    no: t('no'),
  });
  const targets = { az: p.alternates.az, en: p.alternates.en ?? catalogBase('en') } as Record<
    Locale,
    string
  >;
  // English page whose text is the az fallback: not indexable, canonical is the az page.
  const fallback = locale === 'en' && p.contentLocale !== 'en';
  const url = absolute(fallback ? p.alternates.az : productHref(productBase(locale), slug));
  return { t, p, model, targets, fallback, url };
});

function guard(locale: string, folder: 'az' | 'en'): Locale {
  if (!hasLocale(LOCALES, locale) || locale !== folder) notFound();
  setRequestLocale(locale);
  return locale;
}

export async function productMetadata(
  props: ProductRouteProps,
  folder: 'az' | 'en',
): Promise<Metadata> {
  const params = await props.params;
  const locale = guard(params.locale, folder);
  const { t, p, fallback, url } = await resolve(locale, params.slug);
  const description =
    p.seoDescription ??
    (p.description ? p.description.replace(/\s+/g, ' ').trim().slice(0, 155) : null) ??
    t('metaDescription', { name: p.name });
  const hasEn = p.alternates.en !== null;
  return {
    title: p.seoTitle ?? p.name,
    description,
    robots: fallback ? { index: false, follow: true } : { index: true, follow: true },
    alternates: {
      canonical: url,
      ...(fallback || !hasEn
        ? {}
        : {
            languages: {
              az: absolute(p.alternates.az),
              en: absolute(p.alternates.en ?? p.alternates.az),
              'x-default': absolute(p.alternates.az),
            },
          }),
    },
  };
}

export async function ProductPage(props: ProductRouteProps & { folder: 'az' | 'en' }) {
  const params = await props.params;
  const locale = guard(params.locale, props.folder);
  const { p, model, targets, url } = await resolve(locale, params.slug);
  const ld = productJsonLd(p, model, { url, absolute });
  return (
    <StorefrontShell locale={locale} targets={targets}>
      {ld.map((d, i) => (
        <script key={i} {...jsonLdScript(d)} />
      ))}
      <ProductView model={model} />
    </StorefrontShell>
  );
}
