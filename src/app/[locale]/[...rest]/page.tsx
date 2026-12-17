import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { CmsPageBody } from '@/components/content/CmsPage';
import { loadPage } from '@/lib/storefront/content';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { CONTENT_SLUG_RULE } from '@/contracts/content';
import { LOCALES } from '@/contracts/locales';
import { pageMetadata, pageTargets } from '@/lib/storefront/content-meta';

type Props = { params: Promise<{ locale: string; rest: string[] }> };

/** One path segment is a CMS slug; anything else, or an unpublished/untranslated slug, is a real 404. */
async function resolve({ params }: Props) {
  const { locale, rest } = await params;
  if (!hasLocale(LOCALES, locale)) return null;
  const slug = rest.length === 1 ? rest[0] : undefined;
  if (!slug || slug.length > 80 || !CONTENT_SLUG_RULE.test(slug)) return null;
  const out = await loadPage(locale, slug);
  if (out.kind === 'missing') return null;
  if (out.kind === 'error') throw new Error('content unavailable');
  return { locale, page: out.page };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const hit = await resolve(props).catch(() => null);
  return hit ? pageMetadata(hit.page) : { robots: { index: false, follow: false } };
}

export default async function CmsRoute(props: Props) {
  const hit = await resolve(props);
  if (!hit) notFound();
  setRequestLocale(hit.locale);
  return (
    <StorefrontShell locale={hit.locale} targets={pageTargets(hit.page)}>
      <CmsPageBody page={hit.page} />
    </StorefrontShell>
  );
}
