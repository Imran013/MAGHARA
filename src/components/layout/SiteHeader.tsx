import { useTranslations } from 'next-intl';
import type { Locale } from '@/contracts/locales';
import { CartLink } from '@/components/cart/CartLink';
import { NavAnchor, type NavEntry } from '@/components/content/NavAnchor';
import { Link } from '@/i18n/navigation';
import { EarthLabel } from './EarthLabel';
import { LanguageSwitcher } from './LanguageSwitcher';
import { MobileMenu } from './MobileMenu';
import { NavLink } from './NavLink';
import { Wordmark } from './Wordmark';
import styles from './SiteHeader.module.css';

const NAV = [
  { href: '/hediyye-qutulari', key: 'giftBoxes' },
  { href: '/kataloq', key: 'gifts' },
  { href: '/oz-qutunu-yarat', key: 'buildBox' },
  { href: '/hediyye-tap', key: 'findGift' },
] as const;

export function SiteHeader({
  locale,
  targets,
  prefetch,
  items,
}: {
  locale: Locale;
  targets: Record<Locale, string>;
  prefetch?: false | undefined;
  /** CMS header menu; empty or missing = the built-in links. */
  items?: readonly NavEntry[];
}) {
  const t = useTranslations('nav');
  const c = useTranslations('common');
  return (
    <header className={styles.header} data-surface="deep">
      <div className={styles.bar}>
        <Link href="/" className={styles.home} prefetch={prefetch ?? null}>
          <Wordmark tail={c('homeTail')} />
        </Link>
        <nav className={styles.nav} aria-label={t('main')}>
          <ul className={styles.list}>
            {items && items.length > 0
              ? items.map((entry) => (
                  <li key={entry.id}>
                    <NavAnchor entry={entry} prefetch={prefetch}>
                      <EarthLabel>{entry.label}</EarthLabel>
                    </NavAnchor>
                  </li>
                ))
              : NAV.map((link) => (
                  <li key={link.href}>
                    <NavLink href={link.href} prefetch={prefetch ?? null}>
                      <EarthLabel>{t(link.key)}</EarthLabel>
                    </NavLink>
                  </li>
                ))}
          </ul>
        </nav>
        <div className={styles.actions}>
          <LanguageSwitcher current={locale} targets={targets} variant="header" />
          <CartLink />
          <MobileMenu openLabel={c('openMenu')} closeLabel={c('closeMenu')} navLabel={t('mobile')}>
            {items && items.length > 0
              ? items.map((entry) => (
                  <NavAnchor key={entry.id} entry={entry} prefetch={prefetch}>
                    <EarthLabel>{entry.label}</EarthLabel>
                  </NavAnchor>
                ))
              : NAV.map((link) => (
                  <NavLink key={link.href} href={link.href} prefetch={prefetch ?? null}>
                    <EarthLabel>{t(link.key)}</EarthLabel>
                  </NavLink>
                ))}
            <LanguageSwitcher current={locale} targets={targets} />
          </MobileMenu>
        </div>
      </div>
    </header>
  );
}
