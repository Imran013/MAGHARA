'use client';
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { CART_EVENT, getCart } from '@/lib/cart-ui/api';
import styles from './Cart.module.css';

/** Header link to the cart with the item count. A failed read leaves a plain cart link. */
export function CartLink() {
  const t = useTranslations('cart');
  const locale = useLocale();
  const [count, setCount] = useState(0);
  useEffect(() => {
    const on = (e: Event) => setCount((e as CustomEvent<number>).detail);
    window.addEventListener(CART_EVENT, on);
    void getCart(locale);
    return () => window.removeEventListener(CART_EVENT, on);
  }, [locale]);
  return (
    <Link
      href="/sebet"
      prefetch={false}
      className={styles.headerLink}
      aria-label={count > 0 ? t('headerCount', { count }) : t('title')}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M4 8h16l-1.5 12h-13zM8.5 8V5.5L12 3l3.5 2.5V8" />
      </svg>
      {count > 0 ? (
        <span className={styles.badge} aria-hidden="true">
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
    </Link>
  );
}
