import { useTranslations } from 'next-intl';
import { LOCALES, type Locale } from '@/contracts/locales';
import styles from './LanguageSwitcher.module.css';

/**
 * Plain links to the other locale's URL of the current page (ADR-022 §1.1). `targets` are built on
 * the server from the routing table, never by rewriting the current path.
 */
export function LanguageSwitcher({
  current,
  targets,
  variant = 'default',
}: {
  current: Locale;
  targets: Record<Locale, string>;
  variant?: 'default' | 'header';
}) {
  const t = useTranslations('lang');
  const cls = variant === 'header' ? `${styles.lang} ${styles.header}` : styles.lang;
  return (
    <div className={cls} role="group" aria-label={t('group')}>
      {LOCALES.map((l) => (
        <a
          key={l}
          href={targets[l]}
          lang={l}
          hrefLang={l}
          aria-label={`${l.toUpperCase()} – ${t(l)}`}
          aria-current={l === current ? 'true' : undefined}
        >
          {l.toUpperCase()}
        </a>
      ))}
    </div>
  );
}
