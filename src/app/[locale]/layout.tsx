import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { RootDocument } from '@/components/layout/RootDocument';
import { RouteCurtain } from '@/components/layout/RouteCurtain';
import { LOCALES } from '@/contracts/locales';

// Per-request CSP nonce (SEC-07) and APP_ORIGIN-based metadata: pages render per request, never at build.
export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'meta' });
  return { title: { default: t('siteName'), template: `%s | ${t('siteName')}` } };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  // The segment is matched against the LOCALES constant; anything else is a plain 404.
  if (!hasLocale(LOCALES, locale)) notFound();
  return (
    <RootDocument lang={locale}>
      <NextIntlClientProvider locale={locale}>
        {children}
        <RouteCurtain />
      </NextIntlClientProvider>
    </RootDocument>
  );
}
