'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import cartStyles from '@/components/cart/Cart.module.css';
import { useMoney } from '@/components/cart/LineSummary';
import type { OrderStatusView } from '@/contracts/orders';
import { Link } from '@/i18n/navigation';
import { call, getCart } from '@/lib/cart-ui/api';

type State = { kind: 'loading' | 'missing' | 'failed' } | { kind: 'ok'; order: OrderStatusView };

/** Backoff between status reads; the last delay repeats while pending (2/min, limit 60/min). */
const DELAYS = [2000, 4000, 8000, 15_000, 30_000];
const RETRYABLE = ['failed', 'cancelled', 'unstarted'] as const;

function viewOf({ status, paymentStatus }: OrderStatusView) {
  if (status === 'expired') return 'expired';
  if (status === 'cancelled') return 'orderCancelled';
  if (status !== 'pending_payment') return 'paid';
  if (paymentStatus === 'failed' || paymentStatus === 'cancelled') return paymentStatus;
  // `initiated`: the provider never answered, so there is nothing to wait for.
  if (paymentStatus === 'initiated') return 'unstarted';
  if (paymentStatus === 'failed_verification') return 'review';
  return 'pending';
}

export function Confirmation({ orderNumber }: { orderNumber: string }) {
  const t = useTranslations('checkout.confirm');
  const c = useTranslations('cart');
  const locale = useLocale();
  const money = useMoney();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [polls, setPolls] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'retryFailed' | 'rateLimited' | 'notAllowed' | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // One key per intent: repeating after a lost response never opens a second attempt.
  const key = useRef<string | null>(null);
  const base = `/api/v1/orders/${encodeURIComponent(orderNumber)}`;

  const load = useCallback(async () => {
    const res = await call<OrderStatusView>('GET', `${base}/status`);
    setState((previous) => {
      if (res.ok) return { kind: 'ok', order: res.data };
      if (res.status === 404) return { kind: 'missing' };
      // A failed poll keeps what is already on screen.
      return previous.kind === 'ok' ? previous : { kind: 'failed' };
    });
    setPolls((n) => n + 1);
  }, [base]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => void load());
    return () => cancelAnimationFrame(frame);
  }, [load]);

  // Kept apart from `state.kind`: a declined payment and a failed read are both "failed".
  const result = state.kind === 'ok' ? viewOf(state.order) : null;

  useEffect(() => {
    if (result !== 'pending') return;
    const delay = DELAYS[Math.min(polls, DELAYS.length) - 1] ?? DELAYS[0];
    const timer = setTimeout(() => void load(), delay);
    return () => clearTimeout(timer);
  }, [result, polls, load]);

  useEffect(() => {
    if (state.kind !== 'loading') heading.current?.focus();
    // The server converts the cart on payment; reading it refreshes the header count.
    if (result === 'paid') void getCart(locale);
  }, [state.kind, result, locale]);

  async function retry() {
    if (busy) return;
    setBusy(true);
    setError(null);
    key.current ??= crypto.randomUUID();
    const res = await call<{ paymentRedirectUrl: string }>(
      'POST',
      `${base}/payments`,
      {},
      { 'idempotency-key': key.current },
    );
    if (res.ok) return window.location.replace(res.data.paymentRedirectUrl);
    if (res.status === 409) await load();
    else {
      setError(
        res.status === 429 ? 'rateLimited' : res.status === 404 ? 'notAllowed' : 'retryFailed',
      );
    }
    setBusy(false);
  }

  async function check() {
    if (busy) return;
    setBusy(true);
    await load();
    setPolls(1);
    setBusy(false);
  }

  const retryable = RETRYABLE.find((v) => v === result);

  return (
    <div className={cartStyles.page}>
      <h1 ref={heading} tabIndex={-1}>
        {result
          ? t(`view.${result}.title`)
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
      {state.kind === 'ok' && result ? (
        <>
          <p>{t(`view.${result}.body`)}</p>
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
          {error ? (
            <p className={cartStyles.error} role="alert">
              {t(error)}
            </p>
          ) : null}
          {retryable ? (
            <div className={cartStyles.row}>
              <button
                type="button"
                className={cartStyles.primary}
                aria-disabled={busy}
                onClick={() => void retry()}
              >
                {t(`action.${retryable}`)}
              </button>
            </div>
          ) : null}
          {result === 'pending' ? (
            <div className={cartStyles.row}>
              <button
                type="button"
                className={cartStyles.secondary}
                aria-disabled={busy}
                onClick={() => void check()}
              >
                {t('check')}
              </button>
            </div>
          ) : null}
          <p className={cartStyles.vh} role="status">
            {busy ? t('working') : ''}
          </p>
        </>
      ) : null}
      <Link href="/" prefetch={false} className={cartStyles.link}>
        {t('home')}
      </Link>
    </div>
  );
}
