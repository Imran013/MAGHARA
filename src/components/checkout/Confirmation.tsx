'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import cartStyles from '@/components/cart/Cart.module.css';
import { useMoney } from '@/components/cart/LineSummary';
import type { OrderStatusView } from '@/contracts/orders';
import { Link } from '@/i18n/navigation';
import { call } from '@/lib/cart-ui/api';

type State = { kind: 'loading' | 'missing' | 'failed' } | { kind: 'ok'; order: OrderStatusView };

export function Confirmation({ orderNumber }: { orderNumber: string }) {
  const t = useTranslations('checkout.confirm');
  const c = useTranslations('cart');
  const money = useMoney();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    const res = await call<OrderStatusView>(
      'GET',
      `/api/v1/orders/${encodeURIComponent(orderNumber)}/status`,
    );
    if (res.ok) setState({ kind: 'ok', order: res.data });
    else setState({ kind: res.status === 404 ? 'missing' : 'failed' });
  }, [orderNumber]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => void load());
    return () => cancelAnimationFrame(frame);
  }, [load]);

  useEffect(() => {
    if (state.kind !== 'loading') heading.current?.focus();
  }, [state.kind]);

  return (
    <div className={cartStyles.page}>
      <h1 ref={heading} tabIndex={-1}>
        {state.kind === 'ok'
          ? t('title')
          : state.kind === 'missing'
            ? t('notFoundTitle')
            : t('metaTitle')}
      </h1>
      {state.kind === 'loading' ? (
        <div aria-busy="true">
          <p className={cartStyles.vh} role="status">
            {t('loading')}
          </p>
          <div className={cartStyles.skeleton} aria-hidden="true" />
        </div>
      ) : null}
      {state.kind === 'missing' ? <p>{t('notFound')}</p> : null}
      {state.kind === 'failed' ? (
        <div className={cartStyles.alert} role="alert">
          <p>{c('loadFailed')}</p>
          <button type="button" className={cartStyles.secondary} onClick={() => void load()}>
            {c('retry')}
          </button>
        </div>
      ) : null}
      {state.kind === 'ok' ? (
        <>
          <dl className={cartStyles.summary}>
            <div>
              <dt>{t('number')}</dt>
              <dd>{state.order.orderNumber}</dd>
            </div>
            <div>
              <dt>{t('statusLabel')}</dt>
              <dd>{t(`status.${state.order.status}`)}</dd>
            </div>
            <div className={cartStyles.total}>
              <dt>{t('total')}</dt>
              <dd>{money(state.order.total.amountMinor)}</dd>
            </div>
          </dl>
          {state.order.status === 'pending_payment' ? <p>{t('awaiting')}</p> : null}
        </>
      ) : null}
      <Link href="/" prefetch={false} className={cartStyles.link}>
        {t('home')}
      </Link>
    </div>
  );
}
