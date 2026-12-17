import { useTranslations } from 'next-intl';
import { ContactBlock } from '@/components/content/ContactBlock';
import { NavAnchor, type NavEntry } from '@/components/content/NavAnchor';
import type { ContactSettings } from '@/contracts/content';
import type { Locale } from '@/contracts/locales';
import { Link } from '@/i18n/navigation';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Wordmark } from './Wordmark';
import styles from './SiteFooter.module.css';

export function SiteFooter({
  locale,
  targets,
  prefetch,
  links,
  contact,
}: {
  locale: Locale;
  targets: Record<Locale, string>;
  prefetch?: false | undefined;
  /** CMS footer menu; empty or missing = the built-in help and company columns. */
  links?: readonly NavEntry[];
  contact?: ContactSettings | null;
}) {
  const t = useTranslations('footer');
  const n = useTranslations('nav');
  const c = useTranslations('common');
  return (
    <footer className={styles.footer} data-surface="deep">
      <div className={styles.inner}>
        <div className={styles.grid}>
          <Link href="/" className={styles.home}>
            <Wordmark large tail={c('homeTail')} />
          </Link>
          <div className={styles.cols}>
            <nav aria-label={t('shop')}>
              <h2>{t('shop')}</h2>
              <ul>
                <li>
                  <Link
                    className="mg-link-nav"
                    href="/hediyye-qutulari"
                    prefetch={prefetch ?? null}
                  >
                    {n('giftBoxes')}
                  </Link>
                </li>
                <li>
                  <Link className="mg-link-nav" href="/kataloq" prefetch={prefetch ?? null}>
                    {n('gifts')}
                  </Link>
                </li>
                <li>
                  <Link className="mg-link-nav" href="/oz-qutunu-yarat" prefetch={prefetch ?? null}>
                    {n('buildBox')}
                  </Link>
                </li>
              </ul>
            </nav>
            {links && links.length > 0 ? (
              <nav aria-label={t('links')}>
                <h2>{t('links')}</h2>
                <ul>
                  {links.map((entry) => (
                    <li key={entry.id}>
                      <NavAnchor entry={entry} className="mg-link-nav" prefetch={prefetch} />
                    </li>
                  ))}
                </ul>
              </nav>
            ) : (
              <>
                <nav aria-label={t('help')}>
                  <h2>{t('help')}</h2>
                  <ul>
                    <li>
                      <Link className="mg-link-nav" href="/catdirilma" prefetch={prefetch ?? null}>
                        {t('delivery')}
                      </Link>
                    </li>
                    <li>
                      <Link
                        className="mg-link-nav"
                        href="/qaytarma-ve-deyisme"
                        prefetch={prefetch ?? null}
                      >
                        {t('returns')}
                      </Link>
                    </li>
                    <li>
                      <Link className="mg-link-nav" href="/elaqe" prefetch={prefetch ?? null}>
                        {t('contact')}
                      </Link>
                    </li>
                  </ul>
                </nav>
                <nav aria-label={t('company')}>
                  <h2>{t('company')}</h2>
                  <ul>
                    <li>
                      <Link className="mg-link-nav" href="/haqqimizda" prefetch={prefetch ?? null}>
                        {t('about')}
                      </Link>
                    </li>
                    <li>
                      <Link
                        className="mg-link-nav"
                        href="/mexfilik-siyaseti"
                        prefetch={prefetch ?? null}
                      >
                        {t('privacy')}
                      </Link>
                    </li>
                    <li>
                      <Link
                        className="mg-link-nav"
                        href="/istifade-sertleri"
                        prefetch={prefetch ?? null}
                      >
                        {t('terms')}
                      </Link>
                    </li>
                  </ul>
                </nav>
              </>
            )}
            {contact ? (
              <section aria-label={t('contactTitle')}>
                <h2>{t('contactTitle')}</h2>
                <ContactBlock contact={contact} />
              </section>
            ) : null}
          </div>
        </div>
        <div className={styles.base}>
          <LanguageSwitcher current={locale} targets={targets} />
          <span>{t('copyright')}</span>
        </div>
      </div>
    </footer>
  );
}
