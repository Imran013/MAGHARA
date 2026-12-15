import 'server-only';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { BoxesView } from '@/components/storefront/BoxesView';
import { LOCALES, type Locale } from '@/contracts/locales';
import { getPathname } from '@/i18n/navigation';
import { getConfig } from '@/server/config';
import type { BoxListItem } from './boxes';

export interface BoxesRouteProps {
  params: Promise<{ locale: string }>;
}

const absolute = (path: string) => new URL(path, getConfig().APP_ORIGIN).toString();
const basePath = (locale: Locale) => getPathname({ href: '/hediyye-qutulari', locale });

async function load(props: BoxesRouteProps) {
  const { locale } = await props.params;
  if (!hasLocale(LOCALES, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'boxes' });
  const home = (await getTranslations({ locale, namespace: 'listing' }))('home');
  return { locale, t, home };
}

/**
 * No box API exists before M4, so the page is an honest empty shell. The English page has no
 * English box content: it is not indexable and its canonical is the az page (as on product pages).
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
  const { locale, t, home } = await load(props);
  const boxes: readonly BoxListItem[] = [];
  return (
    <StorefrontShell
      locale={locale}
      targets={{ az: basePath('az'), en: basePath('en') } as Record<Locale, string>}
    >
      <BoxesView
        boxes={boxes}
        crumbs={[
          { name: home, href: locale === 'en' ? '/en' : '/' },
          { name: t('title'), href: basePath(locale) },
        ]}
        catalogHref={getPathname({ href: '/kataloq', locale })}
      />
    </StorefrontShell>
  );
}
