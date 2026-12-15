import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { LOCALES } from '@/contracts/locales';
import { alternatesFor, switcherTargets } from '@/i18n/alternates';
import type { AppPathname } from '@/i18n/routing';
import styles from './ContentPage.module.css';

export type ContentKey = 'delivery' | 'returns' | 'contact' | 'about' | 'privacy' | 'terms';
export type ContentProps = { params: Promise<{ locale: string }> };

/** Placeholder static pages for the footer routes (MG-145). Copy is sample text until the owner supplies the real text. */
export function contentMetadata(key: ContentKey, pathname: AppPathname) {
  return async ({ params }: ContentProps): Promise<Metadata> => {
    const { locale } = await params;
    if (!hasLocale(LOCALES, locale)) return {};
    const t = await getTranslations({ locale, namespace: `pages.${key}` });
    return {
      title: t('title'),
      description: t('description'),
      alternates: alternatesFor(pathname, locale),
    };
  };
}

export function contentPage(key: ContentKey, pathname: AppPathname) {
  return async function Page({ params }: ContentProps) {
    const { locale } = await params;
    if (!hasLocale(LOCALES, locale)) notFound();
    setRequestLocale(locale);
    const t = await getTranslations(`pages.${key}`);
    const tp = await getTranslations('pages');
    return (
      <StorefrontShell locale={locale} targets={switcherTargets(pathname)}>
        <article className={styles.page}>
          <h1>{t('title')}</h1>
          <div className={styles.prose}>
            <section>
              <h2>{t('s1Title')}</h2>
              <p>{t('s1Body')}</p>
            </section>
            <section>
              <h2>{t('s2Title')}</h2>
              <p>{t('s2Body')}</p>
            </section>
          </div>
          <p className={styles.note}>{tp('sample')}</p>
        </article>
      </StorefrontShell>
    );
  };
}
