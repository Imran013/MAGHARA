import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { BoxBuilder } from '@/components/box-builder/BoxBuilder';
import styles from '@/components/box-builder/BoxBuilder.module.css';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { LOCALES, type Locale } from '@/contracts/locales';
import { getPathname } from '@/i18n/navigation';
import { getConfig } from '@/server/config';

// Serves `/oz-qutunu-yarat` and, through the next-intl pathname rewrite, `/en/build-your-box`.
interface Props {
  params: Promise<{ locale: string }>;
}

async function resolveLocale(params: Props['params']): Promise<Locale> {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) notFound();
  setRequestLocale(locale);
  return locale;
}

const basePath = (locale: Locale) => getPathname({ href: '/oz-qutunu-yarat', locale });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: 'builder' });
  return {
    title: t('title'),
    description: t('metaDescription'),
    // A per-visitor draft tool: nothing to index, the az page is canonical.
    robots: { index: false, follow: true },
    alternates: { canonical: new URL(basePath('az'), getConfig().APP_ORIGIN).toString() },
  };
}

export default async function Page({ params }: Props) {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: 'builder' });
  return (
    <StorefrontShell
      locale={locale}
      targets={{ az: basePath('az'), en: basePath('en') } as Record<Locale, string>}
    >
      <div className={styles.stage} data-surface="deep">
        <div className={styles.wrap}>
          <header className={styles.head}>
            <h1>{t('title')}</h1>
            <p className={styles.lead}>{t('lead')}</p>
          </header>
          <BoxBuilder
            locale={locale}
            boxesHref={getPathname({ href: '/hediyye-qutulari', locale })}
          />
        </div>
      </div>
    </StorefrontShell>
  );
}
