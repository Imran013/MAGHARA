import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CmsPageBody } from '@/components/content/CmsPage';
import { ContactBlock } from '@/components/content/ContactBlock';
import { loadContact, loadPage } from '@/lib/storefront/content';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import type { Locale } from '@/contracts/locales';
import { LOCALES } from '@/contracts/locales';
import { pageMetadata } from '@/lib/storefront/content-meta';
import { alternatesFor, switcherTargets } from '@/i18n/alternates';
import { getPathname } from '@/i18n/navigation';
import type { AppPathname } from '@/i18n/routing';
import styles from './ContentPage.module.css';

export type ContentKey = 'delivery' | 'returns' | 'contact' | 'about' | 'privacy' | 'terms';
export type ContentProps = { params: Promise<{ locale: string }> };

/** Legal pages keep a visible "draft, not legal text" note until a published CMS page replaces them. */
const LEGAL: ReadonlySet<ContentKey> = new Set(['returns', 'privacy', 'terms']);

/** The migration seeds the returns page under a different slug than its route; try both. */
const SEED_SLUGS: Partial<Record<ContentKey, string>> = { returns: 'qaytarma-siyaseti' };

async function loadCms(key: ContentKey, pathname: AppPathname, locale: Locale) {
  const routeSlug = getPathname({ href: pathname, locale }).split('/').filter(Boolean).pop();
  const seed = locale === 'az' ? SEED_SLUGS[key] : undefined;
  for (const slug of [routeSlug, seed]) {
    if (!slug) continue;
    const out = await loadPage(locale, slug);
    if (out.kind === 'ok') return out.page;
  }
  return null;
}

/** Footer pages (MG-145, MG-221): a published CMS page when one exists, else the sample copy. */
export function contentMetadata(key: ContentKey, pathname: AppPathname) {
  return async ({ params }: ContentProps): Promise<Metadata> => {
    const { locale } = await params;
    if (!hasLocale(LOCALES, locale)) return {};
    const cms = await loadCms(key, pathname, locale);
    if (cms) return { ...pageMetadata(cms), alternates: alternatesFor(pathname, locale) };
    const t = await getTranslations({ locale, namespace: `pages.${key}` });
    return {
      title: t('title'),
      description: t('description'),
      alternates: alternatesFor(pathname, locale),
      ...(LEGAL.has(key) ? { robots: { index: false, follow: false } } : {}),
    };
  };
}

export function contentPage(key: ContentKey, pathname: AppPathname) {
  return async function Page({ params }: ContentProps) {
    const { locale } = await params;
    if (!hasLocale(LOCALES, locale)) notFound();
    setRequestLocale(locale);
    const cms = await loadCms(key, pathname, locale);
    const contact = key === 'contact' ? await loadContact(locale) : null;
    if (cms) {
      return (
        <StorefrontShell locale={locale} targets={switcherTargets(pathname)}>
          <CmsPageBody page={cms}>
            {contact ? <ContactBlock contact={contact} /> : null}
          </CmsPageBody>
        </StorefrontShell>
      );
    }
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
          {contact ? <ContactBlock contact={contact} /> : null}
          <p className={styles.note}>{LEGAL.has(key) ? tp('draftNote') : tp('sample')}</p>
        </article>
      </StorefrontShell>
    );
  };
}
