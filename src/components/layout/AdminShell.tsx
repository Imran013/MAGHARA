import Link from 'next/link';
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { CaveA, WORDMARK_TEXT } from './Wordmark';
import styles from './AdminShell.module.css';

/** Admin chrome (pages/admin-shell.md): left rail, top bar, content. Navigation grows with the admin tasks. */
export function AdminShell({ children }: { children: ReactNode }) {
  const t = useTranslations('admin');
  const c = useTranslations('common');
  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#main">
        {c('skipToContent')}
      </a>
      <aside className={styles.rail} data-surface="deep">
        <span className={styles.brand}>
          {WORDMARK_TEXT}
          <CaveA className={styles.glyph} />
        </span>
        <nav aria-label={t('navLabel')}>
          <ul>
            <li>
              <Link href="/admin" aria-current="page">
                {t('home')}
              </Link>
            </li>
          </ul>
        </nav>
      </aside>
      <div className={styles.body}>
        <header className={styles.top}>
          <span>{t('title')}</span>
        </header>
        <main id="main" className={styles.main}>
          {children}
        </main>
      </div>
    </div>
  );
}
