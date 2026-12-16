import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Confirmation } from '@/components/checkout/Confirmation';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { LOCALES, type Locale } from '@/contracts/locales';
import { orderNumberParams } from '@/contracts/orders';
import { getPathname } from '@/i18n/navigation';

interface Props {
  params: Promise<{ locale: string; orderNumber: string }>;
}

async function resolve(params: Props['params']) {
  const { locale, orderNumber } = await params;
  if (!hasLocale(LOCALES, locale)) notFound();
  if (!orderNumberParams.safeParse({ orderNumber }).success) notFound();
  setRequestLocale(locale);
  return { locale, orderNumber };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await resolve(params);
  const t = await getTranslations({ locale, namespace: 'checkout.confirm' });
  return { title: t('metaTitle'), robots: { index: false, follow: false } };
}

export default async function Page({ params }: Props) {
  const { locale, orderNumber } = await resolve(params);
  const href = (l: Locale) =>
    getPathname({
      href: { pathname: '/sifaris/tesdiq/[orderNumber]', params: { orderNumber } },
      locale: l,
    });
  return (
    <StorefrontShell locale={locale} targets={{ az: href('az'), en: href('en') }}>
      <Confirmation orderNumber={orderNumber} />
    </StorefrontShell>
  );
}
