'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import cartStyles from '@/components/cart/Cart.module.css';
import { useMoney } from '@/components/cart/LineSummary';
import {
  SANDBOX_DECISIONS,
  type SandboxDecision,
  type SandboxPaymentView,
} from '@/contracts/payments';
import { call } from '@/lib/cart-ui/api';
import styles from './Payments.module.css';

type State =
  { kind: 'loading' | 'missing' | 'failed' } | { kind: 'ok'; payment: SandboxPaymentView };

/** The test provider's "hosted page". It has no card fields: the tester only picks an outcome. */
export function SandboxPayment({ paymentId }: { paymentId: string }) {
  const t = useTranslations('checkout.sandbox');
  const c = useTranslations('cart');
  const locale = useLocale();
  const money = useMoney();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState<SandboxDecision | null>(null);
  const [error, setError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const path = `/api/v1/payments/sandbox/${encodeURIComponent(paymentId)}`;

  const load = useCallback(async () => {
    const res = await call<SandboxPaymentView>('GET', path);
    if (res.ok) setState({ kind: 'ok', payment: res.data });
    else setState({ kind: res.status === 404 ? 'missing' : 'failed' });
  }, [path]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => void load());
    return () => cancelAnimationFrame(frame);
  }, [load]);

  useEffect(() => {
    if (state.kind !== 'loading') heading.current?.focus();
  }, [state.kind]);

  // A full navigation through the provider return route; `replace` keeps Back off this page.
  const leave = (orderNumber: string) =>
    window.location.replace(`/odenis/return/${locale}/${encodeURIComponent(orderNumber)}`);

  async function decide(decision: SandboxDecision) {
    if (busy) return;
    setBusy(decision);
    setError(false);
    const res = await call<{ orderNumber: string }>('POST', path, { decision });
    if (res.ok) return leave(res.data.orderNumber);
    if (res.status === 409) await load();
    else setError(true);
    setBusy(null);
  }

  const payment = state.kind === 'ok' ? state.payment : null;
  const open = payment?.status === 'initiated' || payment?.status === 'pending';

  return (
    <div className={cartStyles.page}>
      <p className={styles.banner}>{t('banner')}</p>
      <h1 ref={heading} tabIndex={-1}>
        {state.kind === 'missing' ? t('notFoundTitle') : t('title')}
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
      {payment ? (
        <>
          <dl className={cartStyles.summary}>
            <div>
              <dt>{t('number')}</dt>
              <dd>{payment.orderNumber}</dd>
            </div>
            <div className={cartStyles.total}>
              <dt>{t('amount')}</dt>
              <dd>{money(payment.amount.amountMinor)}</dd>
            </div>
          </dl>
          {error ? (
            <p className={cartStyles.error} role="alert">
              {t('failed')}
            </p>
          ) : null}
          {open ? (
            <div className={styles.choices}>
              {SANDBOX_DECISIONS.map((decision) => (
                <button
                  key={decision}
                  type="button"
                  className={decision === 'approve' ? cartStyles.primary : cartStyles.secondary}
                  aria-disabled={busy !== null}
                  onClick={() => void decide(decision)}
                >
                  {t(`decision.${decision}`)}
                </button>
              ))}
            </div>
          ) : (
            <>
              <p>{t('finished')}</p>
              <div className={cartStyles.row}>
                <button
                  type="button"
                  className={cartStyles.primary}
                  onClick={() => leave(payment.orderNumber)}
                >
                  {t('toOrder')}
                </button>
              </div>
            </>
          )}
          <p className={cartStyles.vh} role="status">
            {busy ? t('sending') : ''}
          </p>
        </>
      ) : null}
    </div>
  );
}
