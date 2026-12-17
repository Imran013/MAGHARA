import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { localePath } from '@/components/auth/paths';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { LOCALES, type Locale } from '@/contracts/locales';
import styles from './Orders.module.css';

type Params = Promise<{ locale: string }>;
type Title = 'detail' | 'lookup' | 'deleted';

/** Private per-visitor pages: never indexed, no referrer. */
export async function ordersMetadata(
  params: Params,
  title: Title,
  orderNumber?: string,
): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'orders.meta' });
  return {
    title: t(title, { orderNumber: orderNumber ?? '' }),
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

/** Storefront shell with one `h1` for the order pages. */
export async function OrdersLayout({
  params,
  path,
  heading,
  orderNumber,
  children,
}: {
  params: Params;
  path: string;
  heading: Title;
  orderNumber?: string;
  children: (locale: Locale) => ReactNode;
}) {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'orders.meta' });
  return (
    <StorefrontShell
      locale={locale}
      targets={{ az: localePath('az', path), en: localePath('en', path) }}
    >
      <div className={styles.wrap}>
        <div className={styles.main}>
          <h1>{t(heading, { orderNumber: orderNumber ?? '' })}</h1>
          {children(locale)}
        </div>
      </div>
    </StorefrontShell>
  );
}
