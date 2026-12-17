'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';
import { accountRequest } from '@/components/account/request';
import { LOGIN, localePath } from '@/components/auth/paths';
import { useMoney } from '@/components/cart/LineSummary';
import { failureMessage } from '@/components/forms/messages';
import type { OrderSummaryView } from '@/contracts/orders';
import { formatDate, statusLabel } from './status';
import styles from './Orders.module.css';

interface Page {
  items: OrderSummaryView[];
  nextCursor: string | null;
}

const PAGE = 10;

/** Order history section of the account page, newest first, "show more" by cursor. */
export function OrderHistory() {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations('orders');
  const h = useTranslations('orders.history');
  const tf = useTranslations('forms');
  const money = useMoney();
  const titleId = useId();
  const [items, setItems] = useState<OrderSummaryView[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  const fetchPage = useCallback(
    async (after: string | null) => {
      const query = `limit=${PAGE}${after === null ? '' : `&cursor=${encodeURIComponent(after)}`}`;
      const result = await accountRequest<Page>('GET', `/api/v1/account/orders?${query}`);
      if (!result.ok && result.failure.kind === 'unauthenticated') {
        router.replace(localePath(locale, LOGIN));
        return null;
      }
      return result;
    },
    [locale, router],
  );

  const load = useCallback(async () => {
    setError(null);
    setItems(null);
    const result = await fetchPage(null);
    if (result === null) return;
    if (result.ok) {
      setItems(result.data.items);
      setCursor(result.data.nextCursor);
    } else setError(failureMessage(result.failure, tf));
  }, [fetchPage, tf]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function loadMore() {
    if (cursor === null || more) return;
    setMore(true);
    setMoreError(null);
    const result = await fetchPage(cursor);
    setMore(false);
    if (result === null) return;
    if (result.ok) {
      setItems((current) => {
        const seen = new Set((current ?? []).map((o) => o.orderNumber));
        return [...(current ?? []), ...result.data.items.filter((o) => !seen.has(o.orderNumber))];
      });
      setCursor(result.data.nextCursor);
    } else setMoreError(failureMessage(result.failure, tf));
  }

  return (
    <section className={`${styles.block} ${styles.section}`} aria-labelledby={titleId}>
      <h2 id={titleId}>{h('title')}</h2>
      {items === null && error === null ? (
        <div aria-busy="true">
          <p className={styles.vh} role="status">
            {h('loading')}
          </p>
          <div className={styles.skeleton} aria-hidden="true" />
        </div>
      ) : null}
      {error !== null ? (
        <>
          <p role="alert" className={styles.error}>
            {error}
          </p>
          <button type="button" className={styles.action} onClick={() => void load()}>
            {h('retry')}
          </button>
        </>
      ) : null}
      {items !== null && items.length === 0 ? <p className={styles.muted}>{h('empty')}</p> : null}
      {items !== null && items.length > 0 ? (
        <ul className={styles.list}>
          {items.map((order) => (
            <li key={order.orderNumber} className={styles.row}>
              <Link
                className={styles.rowLink}
                href={localePath(locale, `/hesab/sifarisler/${order.orderNumber}`)}
                aria-label={h('view', { orderNumber: order.orderNumber })}
              >
                {order.orderNumber}
              </Link>
              <span className={styles.meta}>
                <span>{h('placed', { date: formatDate(order.placedAt) })}</span>
                <span>{`${h('total')}: ${money(order.total.amountMinor)}`}</span>
              </span>
              <span className={styles.badge}>{statusLabel(t, 'order', order.status)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {moreError !== null ? (
        <p role="alert" className={styles.error}>
          {`${h('moreFailed')} ${moreError}`}
        </p>
      ) : null}
      {cursor !== null ? (
        <button
          type="button"
          className={styles.action}
          disabled={more}
          onClick={() => void loadMore()}
        >
          {more ? h('loadingMore') : h('more')}
        </button>
      ) : null}
    </section>
  );
}
