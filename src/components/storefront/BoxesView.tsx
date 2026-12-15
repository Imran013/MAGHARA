import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { CardView } from '@/lib/storefront/cards';
import list from './ListingView.module.css';
import { ProductCard } from './ProductCard';
import styles from './BoxesView.module.css';

export interface BoxesViewProps {
  /** Box cards in list order; the contents count sits in the small line above the name. */
  cards: readonly CardView[];
  /** Number of published boxes (first page of the API). */
  total: number;
  crumbs: readonly { name: string; href: string }[];
  catalogHref: string;
  /** Link that shows one more page of boxes; null when the list is complete. */
  moreHref: string | null;
}

export function BoxesView({ cards, total, crumbs, catalogHref, moreHref }: BoxesViewProps) {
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
      {cards.length > 0 ? (
        <section aria-labelledby="boxes-list">
          <h2 id="boxes-list" className={list.vh}>
            {t('list')}
          </h2>
          <p className={styles.count} role="status" aria-live="polite">
            {t('shown', { shown: cards.length, total })}
          </p>
          <ul className={list.grid}>
            {cards.map((c, i) => (
              <ProductCard key={c.id} card={c} priority={i < 4} />
            ))}
          </ul>
          {moreHref ? (
            <div className={styles.more}>
              <Link className={list.btn} href={moreHref} prefetch={false} scroll={false}>
                {t('loadMore')}
              </Link>
            </div>
          ) : null}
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
      <ul className={list.grid} aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className={list.skCard} />
        ))}
      </ul>
    </div>
  );
}
