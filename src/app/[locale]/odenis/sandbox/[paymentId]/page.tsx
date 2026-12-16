import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { SandboxPayment } from '@/components/payments/SandboxPayment';
import { LOCALES, type Locale } from '@/contracts/locales';
import { sandboxPaymentParams } from '@/contracts/payments';
import { getPathname } from '@/i18n/navigation';
import { getPaymentRuntime } from '@/server/payments';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ locale: string; paymentId: string }>;
}

function sandboxEnabled(): boolean {
  try {
    return getPaymentRuntime().sandbox !== undefined;
  } catch {
    return false;
  }
}

async function resolve(params: Props['params']) {
  const { locale, paymentId } = await params;
  if (!hasLocale(LOCALES, locale) || !sandboxEnabled()) notFound();
  if (!sandboxPaymentParams.safeParse({ paymentId }).success) notFound();
  setRequestLocale(locale);
  return { locale, paymentId };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await resolve(params);
  const t = await getTranslations({ locale, namespace: 'checkout.sandbox' });
  return { title: t('metaTitle'), robots: { index: false, follow: false } };
}

export default async function Page({ params }: Props) {
  const { locale, paymentId } = await resolve(params);
  const href = (l: Locale) =>
    getPathname({
      href: { pathname: '/odenis/sandbox/[paymentId]', params: { paymentId } },
      locale: l,
    });
  return (
    <StorefrontShell locale={locale} targets={{ az: href('az'), en: href('en') }}>
      <SandboxPayment paymentId={paymentId} />
    </StorefrontShell>
  );
}
