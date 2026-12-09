import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { Locale } from '@/contracts/locales';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import styles from './StorefrontShell.module.css';

/**
 * Storefront chrome: skip link, header, main landmark, footer. `targets` = other-locale hrefs of this page.
 * `prefetch={false}` is for the 404 page only: Next 16.5.1 re-prefetches proxy-rewritten links without end
 * when the current page is the client-rendered not-found shell (MG-020 finding 1).
 */
export function StorefrontShell({
  locale,
  targets,
  prefetch,
  children,
}: {
  locale: Locale;
  targets: Record<Locale, string>;
  prefetch?: false | undefined;
  children: ReactNode;
}) {
  const t = useTranslations('common');
  return (
    <>
      <a className={styles.skip} href="#main">
        {t('skipToContent')}
      </a>
      <SiteHeader locale={locale} targets={targets} prefetch={prefetch} />
      <main id="main" className={styles.main}>
        {children}
      </main>
      <SiteFooter locale={locale} targets={targets} prefetch={prefetch} />
    </>
  );
}
