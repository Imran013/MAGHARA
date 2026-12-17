import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { LOCALES, type Locale } from '@/contracts/locales';
import { localePath } from './paths';
import styles from './Auth.module.css';

type TitleKey = 'login' | 'register' | 'verify' | 'reset' | 'account' | 'emailChange';

/** Auth pages are private account surfaces: never indexed, no hreflang alternates. */
export async function authMetadata(
  params: Promise<{ locale: string }>,
  titleKey: TitleKey,
): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'auth.meta' });
  return {
    title: t(titleKey),
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

/** Shell + heading + decorative cave panel for one auth page. */
export async function AuthLayout({
  params,
  path,
  titleKey,
  children,
}: {
  params: Promise<{ locale: string }>;
  path: string;
  titleKey: TitleKey;
  children: (locale: Locale) => ReactNode;
}) {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('auth');
  const targets = { az: localePath('az', path), en: localePath('en', path) };
  return (
    <StorefrontShell locale={locale} targets={targets}>
      <div className={styles.wrap}>
        <div className={styles.main}>
          <h1>{t(`meta.${titleKey}`)}</h1>
          {children(locale)}
        </div>
        <div className={styles.panel} data-surface="deep" aria-hidden="true" />
      </div>
    </StorefrontShell>
  );
}
