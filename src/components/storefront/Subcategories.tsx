'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import styles from './ListingView.module.css';

const LIMIT = 8;

/** Text links; beyond eight they collapse behind "Daha çox" (listing.md). */
export function Subcategories({ items }: { items: readonly { name: string; href: string }[] }) {
  const t = useTranslations('listing');
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const shown = all ? items : items.slice(0, LIMIT);
  return (
    <nav aria-label={t('subcategories')} className={styles.subcats}>
      <ul>
        {shown.map((c) => (
          <li key={c.href}>
            <Link href={c.href} prefetch={false}>
              {c.name}
            </Link>
          </li>
        ))}
        {items.length > LIMIT ? (
          <li>
            <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? t('fewerCategories') : t('moreCategories')}
            </button>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
