import { useTranslations } from 'next-intl';
import type { Locale } from '@/contracts/locales';
import { CartLink } from '@/components/cart/CartLink';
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
}: {
  locale: Locale;
  targets: Record<Locale, string>;
  prefetch?: false | undefined;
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
            {NAV.map((item) => (
              <li key={item.href}>
                <NavLink href={item.href} prefetch={prefetch ?? null}>
                  <EarthLabel>{t(item.key)}</EarthLabel>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.actions}>
          <LanguageSwitcher current={locale} targets={targets} variant="header" />
          <CartLink />
          <MobileMenu openLabel={c('openMenu')} closeLabel={c('closeMenu')} navLabel={t('mobile')}>
            {NAV.map((item) => (
              <NavLink key={item.href} href={item.href} prefetch={prefetch ?? null}>
                <EarthLabel>{t(item.key)}</EarthLabel>
              </NavLink>
            ))}
            <LanguageSwitcher current={locale} targets={targets} />
          </MobileMenu>
        </div>
      </div>
    </header>
  );
}
