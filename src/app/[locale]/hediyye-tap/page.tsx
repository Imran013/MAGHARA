import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import styles from '@/components/discovery/Discovery.module.css';
import { DiscoveryFlow } from '@/components/discovery/DiscoveryFlow';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { LOCALES, type Locale } from '@/contracts/locales';
import { alternatesFor, switcherTargets } from '@/i18n/alternates';
import { getPathname } from '@/i18n/navigation';
import { loadDiscovery } from '@/lib/discovery/load';

// Serves `/hediyye-tap` and, through the next-intl pathname rewrite, `/en/find-a-gift`.
interface Props {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function resolveLocale(params: Props['params']): Promise<Locale> {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) notFound();
  setRequestLocale(locale);
  return locale;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: 'discovery' });
  // Answer and result URLs are shareable but never indexed.
  const answered = Object.keys(await searchParams).length > 0;
  return {
    title: t('title'),
    description: t('metaDescription'),
    robots: { index: !answered, follow: true },
    alternates: alternatesFor('/hediyye-tap', locale),
  };
}

export default async function Page({ params }: Props) {
  const locale = await resolveLocale(params);
  const flow = await loadDiscovery(locale);
  return (
    <StorefrontShell locale={locale} targets={switcherTargets('/hediyye-tap')}>
      <div className={styles.stage} data-surface="deep">
        <DiscoveryFlow
          locale={locale}
          steps={flow?.steps ?? []}
          catalogHref={getPathname({ href: '/kataloq', locale })}
        />
      </div>
    </StorefrontShell>
  );
}
