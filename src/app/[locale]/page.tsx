import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { loadHome } from '@/lib/storefront/content';
import { HomeBlocks } from '@/components/content/HomeBlocks';
import { EarthLabel } from '@/components/layout/EarthLabel';
import { EmberPanel } from '@/components/home/EmberPanel';
import { HeroWindow } from '@/components/home/HeroWindow';
import { Recipients } from '@/components/home/Recipients';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { LOCALES } from '@/contracts/locales';
import { alternatesFor, switcherTargets } from '@/i18n/alternates';
import { Link } from '@/i18n/navigation';
import styles from './page.module.css';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    title: { absolute: t('homeTitle') },
    description: t('homeDescription'),
    alternates: alternatesFor('/', locale),
  };
}

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('home');
  const tp = await getTranslations('pages');
  const home = await loadHome(locale);
  if (home && home.blocks.length > 0) {
    return (
      <StorefrontShell locale={locale} targets={switcherTargets('/')}>
        <HomeBlocks blocks={home.blocks} locale={locale} fallbackTitle={t('title')} />
      </StorefrontShell>
    );
  }
  return (
    <StorefrontShell locale={locale} targets={switcherTargets('/')}>
      <section className={styles.hero} data-surface="deep" aria-labelledby="home-title">
        <div className={styles.inner}>
          <div className={styles.copy}>
            <h1 id="home-title">{t('title')}</h1>
            <p className={styles.lead}>{t('lead')}</p>
            <div className={styles.cta}>
              <Link className={styles.primary} href="/hediyye-tap">
                {t('primaryCta')}
              </Link>
              <Link className={styles.tertiary} href="/hediyye-qutulari">
                <EarthLabel>{t('secondaryCta')}</EarthLabel>
              </Link>
            </div>
          </div>
          <HeroWindow sample={tp('sample')} />
        </div>
      </section>
      <Recipients />
      <EmberPanel />
    </StorefrontShell>
  );
}
