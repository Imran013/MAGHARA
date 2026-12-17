import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { loadContact, loadNavigation, navHref } from '@/lib/storefront/content';
import type { NavEntry } from '@/components/content/NavAnchor';
import type { PublicNavItem } from '@/contracts/content';
import type { Locale } from '@/contracts/locales';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import styles from './StorefrontShell.module.css';

const entries = (items: readonly PublicNavItem[], locale: Locale): NavEntry[] =>
  items.map((i) => ({ id: i.id, label: i.label, ...navHref(i.target, locale) }));

/**
 * Storefront chrome: skip link, header, main landmark, footer. `targets` = other-locale hrefs of this page.
 * Header and footer links and the footer contact block come from the content API (MG-221); an empty
 * menu or an unavailable API keeps the built-in links, so the chrome never fails with the CMS.
 * `prefetch={false}` is for the 404 page only: Next 16.5.1 re-prefetches proxy-rewritten links without end
 * when the current page is the client-rendered not-found shell (MG-020 finding 1).
 */
export async function StorefrontShell({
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
  const [t, nav, contact] = await Promise.all([
    getTranslations({ locale, namespace: 'common' }),
    loadNavigation(locale),
    loadContact(locale),
  ]);
  return (
    <>
      <a className={styles.skip} href="#main">
        {t('skipToContent')}
      </a>
      <SiteHeader
        locale={locale}
        targets={targets}
        prefetch={prefetch}
        items={entries(nav?.menus.header ?? [], locale)}
      />
      <main id="main" className={styles.main}>
        {children}
      </main>
      <SiteFooter
        locale={locale}
        targets={targets}
        prefetch={prefetch}
        links={entries(nav?.menus.footer ?? [], locale)}
        contact={contact}
      />
    </>
  );
}
