import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CartView } from '@/components/cart/CartView';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { LOCALES, type Locale } from '@/contracts/locales';
import { switcherTargets } from '@/i18n/alternates';

interface Props {
  params: Promise<{ locale: string }>;
}

async function resolveLocale(params: Props['params']): Promise<Locale> {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) notFound();
  setRequestLocale(locale);
  return locale;
}

// Serves `/sebet` and `/en/cart`. Per visitor: never indexed.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: 'cart' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

export default async function Page({ params }: Props) {
  const locale = await resolveLocale(params);
  return (
    <StorefrontShell locale={locale} targets={switcherTargets('/sebet')}>
      <CartView />
    </StorefrontShell>
  );
}
