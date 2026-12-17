import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { RootDocument } from '@/components/layout/RootDocument';
import { RouteCurtain } from '@/components/layout/RouteCurtain';
import { LOCALES } from '@/contracts/locales';
import { getConfig } from '@/server/config';
import { getDb } from '@/server/context';
import { readContactSettings } from '@/server/content';
import { organizationJsonLd } from '@/server/seo';
import { jsonLdScript } from '@/server/shared';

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

/** Organization JSON-LD from the contact settings; a settings read failure never breaks the page. */
async function organizationScript(): Promise<ReturnType<typeof jsonLdScript> | null> {
  try {
    const { value } = await readContactSettings(await getDb());
    return jsonLdScript(organizationJsonLd({ origin: getConfig().APP_ORIGIN, contact: value }));
  } catch {
    return null;
  }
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
  const ld = await organizationScript();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <RootDocument lang={locale}>
      {ld !== null && <script {...ld} nonce={nonce} />}
      <NextIntlClientProvider locale={locale}>
        {children}
        <RouteCurtain />
      </NextIntlClientProvider>
    </RootDocument>
  );
}
