import 'server-only';
import type { Metadata } from 'next';
import type { PublicPageView } from '@/contracts/content';
import { DEFAULT_LOCALE, type Locale } from '@/contracts/locales';
import { getConfig } from '@/server/config';

const prefix = (locale: Locale) => (locale === 'en' ? '/en' : '');

/** Absolute URL of a page slug in a locale (origin = APP_ORIGIN, never the request host). */
function pageUrl(locale: Locale, slug: string): string {
  return new URL(`${prefix(locale)}/${slug}`, getConfig().APP_ORIGIN).toString();
}

/** Relative hrefs of each locale's version for the language switcher; a missing translation points home. */
export function pageTargets(page: PublicPageView): Record<Locale, string> {
  const targets = { az: '/', en: '/en' } as Record<Locale, string>;
  targets[page.locale] = `${prefix(page.locale)}/${page.slug}`;
  for (const a of page.alternates) targets[a.locale] = `${prefix(a.locale)}/${a.slug}`;
  return targets;
}

export function pageMetadata(page: PublicPageView): Metadata {
  const languages: Record<string, string> = { [page.locale]: pageUrl(page.locale, page.slug) };
  for (const a of page.alternates) languages[a.locale] = pageUrl(a.locale, a.slug);
  const dflt = languages[DEFAULT_LOCALE];
  if (dflt) languages['x-default'] = dflt;
  return {
    title: page.seoTitle ?? page.title,
    ...(page.seoDescription ? { description: page.seoDescription } : {}),
    alternates: { canonical: pageUrl(page.locale, page.slug), languages },
    ...(page.noindex ? { robots: { index: false, follow: false } } : {}),
  };
}
