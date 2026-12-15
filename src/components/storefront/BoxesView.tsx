import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { BoxListItem } from '@/lib/storefront/boxes';
import list from './ListingView.module.css';
import styles from './BoxesView.module.css';

export interface BoxesViewProps {
  /** Box list slot. Empty until M4 provides box data. */
  boxes: readonly BoxListItem[];
  crumbs: readonly { name: string; href: string }[];
  catalogHref: string;
}

export function BoxesView({ boxes, crumbs, catalogHref }: BoxesViewProps) {
  const t = useTranslations('boxes');
  const l = useTranslations('listing');
  return (
    <div className={list.wrap}>
      <nav className={list.crumbs} aria-label={l('breadcrumb')}>
        <ol>
          {crumbs.map((c, i) => (
            <li key={c.href}>
              {i === crumbs.length - 1 ? (
                <span aria-current="page">{c.name}</span>
              ) : (
                <Link href={c.href} prefetch={false}>
                  {c.name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <header className={list.head}>
        <h1>{t('title')}</h1>
        <p className={list.lead}>{t('lead')}</p>
      </header>
      {boxes.length > 0 ? (
        <section aria-label={t('list')}>
          <p className={styles.count} role="status" aria-live="polite">
            {t('count', { count: boxes.length })}
          </p>
          <ul className={styles.grid}>
            {boxes.map((b) => (
              <li key={b.id}>
                <Link className={styles.card} href={b.href} prefetch={false}>
                  <h2>{b.name}</h2>
                  <span className={styles.meta}>
                    <span>{t('items', { count: b.itemCount })}</span>
                    <span className={styles.price}>{b.price}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className={styles.empty} aria-labelledby="boxes-empty">
          <svg className={styles.mark} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
            <path
              d="M8 26h48v30H8zM4 16h56v10H4zM32 16v40"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
          </svg>
          <div className={styles.copy}>
            <h2 id="boxes-empty">{t('emptyTitle')}</h2>
            <p>{t('emptyText')}</p>
            <Link className={list.btn} href={catalogHref} prefetch={false}>
              {t('toCatalog')}
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

export function BoxesSkeleton() {
  const t = useTranslations('boxes');
  return (
    <div className={list.wrap} aria-busy="true">
      <p className={list.vh} role="status">
        {t('loading')}
      </p>
      <div className={list.skHead} />
      <div className={styles.skPanel} aria-hidden="true" />
    </div>
  );
}
