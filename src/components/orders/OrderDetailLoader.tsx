'use client';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { accountRequest } from '@/components/account/request';
import { ACCOUNT, LOGIN, localePath } from '@/components/auth/paths';
import { failureMessage } from '@/components/forms/messages';
import type { OrderDetailView } from '@/contracts/orders';
import { OrderDetail } from './OrderDetail';
import styles from './Orders.module.css';

type State =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'failed'; message: string }
  | { kind: 'ok'; order: OrderDetailView };

/** Signed-in order page: loading, 404, 429 and generic failure each get their own message. */
export function OrderDetailLoader({ orderNumber }: { orderNumber: string }) {
  const locale = useLocale();
  const router = useRouter();
  const d = useTranslations('orders.detail');
  const tf = useTranslations('forms');
  const [state, setState] = useState<State>({ kind: 'loading' });
  const alert = useRef<HTMLParagraphElement>(null);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const result = await accountRequest<OrderDetailView>(
      'GET',
      `/api/v1/account/orders/${encodeURIComponent(orderNumber)}`,
    );
    if (result.ok) return setState({ kind: 'ok', order: result.data });
    if (result.failure.kind === 'unauthenticated') return router.replace(localePath(locale, LOGIN));
    if (result.status === 404) return setState({ kind: 'missing' });
    setState({ kind: 'failed', message: failureMessage(result.failure, tf) });
  }, [orderNumber, locale, router, tf]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  useEffect(() => {
    if (state.kind === 'missing' || state.kind === 'failed') alert.current?.focus();
  }, [state.kind]);

  return (
    <div className={styles.stack}>
      {state.kind === 'loading' ? (
        <div aria-busy="true">
          <p className={styles.vh} role="status">
            {d('loading')}
          </p>
          <div className={styles.skeleton} aria-hidden="true" />
        </div>
      ) : null}
      {state.kind === 'ok' ? <OrderDetail order={state.order} /> : null}
      {state.kind === 'missing' ? (
        <>
          <p ref={alert} tabIndex={-1} role="alert" className={styles.error}>
            {d('notFound')}
          </p>
          <p className={styles.muted}>{d('notFoundHelp')}</p>
          <Link className={styles.action} href={localePath(locale, '/sifaris-axtar')}>
            {d('lookupLink')}
          </Link>
        </>
      ) : null}
      {state.kind === 'failed' ? (
        <>
          <p ref={alert} tabIndex={-1} role="alert" className={styles.error}>
            {state.message}
          </p>
          <button type="button" className={styles.action} onClick={() => void load()}>
            {d('retry')}
          </button>
        </>
      ) : null}
      <Link className={styles.action} href={localePath(locale, ACCOUNT)}>
        {d('back')}
      </Link>
    </div>
  );
}
