'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AdminPaymentListItem, AdminPaymentView, RefundView } from '@/contracts/payments';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminFailure } from '../admin-api';
import { ErrorState, LoadingRows } from '../admin-states';
import { formatMinor } from '../catalog/money';
import { formatDateTime } from '../format-date';
import { useStepUp } from '../StepUp';
import { useAdminQuery } from '../use-admin-query';
import { ActionError, RefundDialog, ResolveDialog } from './PaymentDialogs';
import {
  canRefundPayment,
  createRefundKeys,
  isPaymentStatus,
  PAYMENTS_PATH,
  paymentsListPath,
  refundTotals,
  type RefundRequest,
} from './payments-view';
import styles from '../Admin.module.css';
import local from './Payments.module.css';

interface Note {
  text: string;
  tone: 'ok' | 'warn';
}

const OUTCOMES = [
  'pending',
  'applied',
  'duplicate_state',
  'stale',
  'amount_mismatch',
  'unknown_payment',
  'late_success',
  'error',
] as const;
const EVENT_TYPES = [
  'status_query',
  'authorized',
  'paid',
  'failed',
  'cancelled',
  'refunded',
] as const;

const known = <T extends string>(list: readonly T[], value: string | null): T | null =>
  list.find((item) => item === value) ?? null;

export function OrderPayments({
  orderNumber,
  canRefund,
}: {
  orderNumber: string;
  canRefund: boolean;
}) {
  const t = useTranslations('admin.payments');
  // The detail endpoint is keyed by order id and carries no order fields: both come from the list.
  const summary = useAdminQuery<Page<AdminPaymentListItem>>(
    paymentsListPath({ status: null, review: null, orderNumber }, null),
  );
  const head = summary.result?.ok ? summary.result.data.items[0] : undefined;
  const detail = useAdminQuery<{ items: AdminPaymentView[] }>(
    head ? `/api/v1/admin/orders/${head.orderId}/payments` : null,
  );
  const reviews = summary.result?.ok
    ? [...new Set(summary.result.data.items.map((item) => item.reviewReason))]
    : [];
  const [note, setNote] = useState<Note | null>(null);
  const noteRef = useRef<HTMLParagraphElement>(null);
  // Keys live as long as this screen.
  const [keys] = useState(createRefundKeys);

  // The button that started an action may be gone after the reload: land on the result message.
  useEffect(() => {
    if (note) noteRef.current?.focus();
  }, [note]);

  function reload() {
    summary.reload();
    detail.reload();
  }

  function done(next: Note) {
    setNote(next);
    reload();
  }

  function settled(refund: RefundView) {
    const amount = formatMinor(refund.amount.amountMinor);
    if (refund.status === 'pending') {
      done({ tone: 'warn', text: t('refundPending', { amount }) });
      return;
    }
    done(
      refund.status === 'succeeded'
        ? { tone: 'ok', text: t('refundDone', { amount }) }
        : { tone: 'warn', text: t('refundFailed', { amount }) },
    );
  }

  return (
    <section className={styles.page} aria-labelledby="order-payments-title">
      <div>
        <Link href="/admin/odenisler" className={styles.cellLink}>
          {t('back')}
        </Link>
      </div>
      <div className={styles.header}>
        <h1 id="order-payments-title" className={styles.title}>
          {t('orderTitle', { number: orderNumber })}
        </h1>
      </div>

      {note && (
        <p
          ref={noteRef}
          tabIndex={-1}
          role="status"
          className={`${styles.notice} ${styles.focusTarget} ${note.tone === 'warn' ? styles.noticeError : ''}`}
        >
          {note.text}
        </p>
      )}

      {summary.result === null && <LoadingRows rows={4} />}
      {summary.result && !summary.result.ok && (
        <ErrorState failure={summary.result} onRetry={summary.reload} />
      )}
      {summary.result?.ok && !head && <p className={styles.notice}>{t('notFound')}</p>}

      {head && (
        <>
          <p className={styles.hint}>
            {t('orderStatusLine', { status: t(`orderStatus.${head.orderStatus}`) })}
          </p>
          {reviews.map(
            (reason) =>
              reason !== null && (
                <p key={reason} className={`${styles.notice} ${styles.noticeError}`}>
                  {t('reviewNotice', { reason: t(`review.${reason}`) })}
                </p>
              ),
          )}
          {detail.result === null && <LoadingRows rows={4} />}
          {detail.result && !detail.result.ok && (
            <ErrorState failure={detail.result} onRetry={detail.reload} />
          )}
          {detail.result?.ok &&
            detail.result.data.items.map((payment, index, all) => (
              <Attempt
                key={payment.id}
                payment={payment}
                number={all.length - index}
                canRefund={canRefund}
                keys={keys}
                onSettled={settled}
                onDone={done}
                onStale={reload}
              />
            ))}
        </>
      )}
    </section>
  );
}

function Attempt({
  payment,
  number,
  canRefund,
  keys,
  onSettled,
  onDone,
  onStale,
}: {
  payment: AdminPaymentView;
  number: number;
  canRefund: boolean;
  keys: ReturnType<typeof createRefundKeys>;
  onSettled: (refund: RefundView) => void;
  onDone: (note: Note) => void;
  onStale: () => void;
}) {
  const t = useTranslations('admin.payments');
  const stepUp = useStepUp();
  const [dialog, setDialog] = useState<'refund' | 'resolve' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const totals = refundTotals(payment);
  const titleId = `attempt-${payment.id}`;

  async function reconcile() {
    if (busy) return;
    setBusy('reconcile');
    setFailure(null);
    const result = await adminFetch<{ status: string; result: string }>(
      'POST',
      `${PAYMENTS_PATH}/${payment.id}/reconcile`,
      { body: {} },
    );
    setBusy(null);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    const { status } = result.data;
    const outcome = known(OUTCOMES, result.data.result);
    onDone({
      tone: 'ok',
      text: t('reconciled', {
        outcome: outcome ? t(`outcome.${outcome}`) : result.data.result,
        status: isPaymentStatus(status) ? t(`status.${status}`) : status,
      }),
    });
  }

  async function askAgain(refundId: string) {
    if (busy) return;
    setBusy(refundId);
    setFailure(null);
    const result = await stepUp(() =>
      adminFetch<RefundView>('POST', `${PAYMENTS_PATH}/${payment.id}/refunds/${refundId}/reask`, {
        body: {},
      }),
    );
    setBusy(null);
    if (!result.ok) {
      setFailure(result);
      onStale();
      return;
    }
    onSettled(result.data);
  }

  const refundable = canRefund && canRefundPayment(payment);
  const resolvable = canRefund && payment.status === 'failed_verification';
  const queryable = canRefund && payment.providerRef !== null;

  return (
    <section className={local.attempt} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.sectionTitle}>
        {t('attempt', { number })}
      </h2>
      <p className={local.line}>
        <span className={styles.chip}>{t(`status.${payment.status}`)}</span>
        {payment.isTest && <span className={styles.chip}>{t('test')}</span>}
      </p>
      <dl className={local.facts}>
        <Fact label={t('colAmount')}>{formatMinor(payment.amount.amountMinor)}</Fact>
        <Fact label={t('refundedConfirmed')}>{formatMinor(totals.confirmed)}</Fact>
        {totals.pending > 0 && (
          <Fact label={t('refundedPending')}>{formatMinor(totals.pending)}</Fact>
        )}
        <Fact label={t('provider')}>{payment.provider}</Fact>
        <Fact label={t('mode')}>{payment.isTest ? t('modeTest') : t('modeLive')}</Fact>
        <Fact label={t('providerRef')}>
          <span className={styles.mono}>{payment.providerRef ?? '-'}</span>
        </Fact>
        <Fact label={t('colInitiated')}>{formatDateTime(payment.initiatedAt)}</Fact>
        <Fact label={t('paidAt')}>{payment.paidAt ? formatDateTime(payment.paidAt) : '-'}</Fact>
      </dl>

      {(queryable || refundable || resolvable) && (
        <div className={styles.actions}>
          {queryable && (
            <button
              type="button"
              className={styles.button}
              aria-disabled={busy !== null}
              onClick={reconcile}
            >
              {busy === 'reconcile' ? t('reconciling') : t('reconcile')}
            </button>
          )}
          {refundable && (
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                keys.dialogOpened(payment);
                setDialog('refund');
              }}
            >
              {t('refund')}
            </button>
          )}
          {resolvable && (
            <button type="button" className={styles.button} onClick={() => setDialog('resolve')}>
              {t('resolve')}
            </button>
          )}
        </div>
      )}
      {failure && <ActionError failure={failure} />}

      <h3>{t('refunds')}</h3>
      {payment.refunds.length === 0 ? (
        <p className={styles.hint}>{t('noRefunds')}</p>
      ) : (
        <ul className={local.records}>
          {payment.refunds.map((refund) => (
            <li key={refund.id}>
              <p className={local.line}>
                <strong>{formatMinor(refund.amount.amountMinor)}</strong>
                <span className={styles.chip}>{t(`refundStatus.${refund.status}`)}</span>
                <span className={styles.hint}>
                  {[t(`refundMode.${refund.mode}`), formatDateTime(refund.createdAt, false)].join(
                    ' · ',
                  )}
                </span>
              </p>
              <p className={local.line}>{refund.reason}</p>
              {canRefund && refund.status === 'pending' && refund.mode === 'provider' && (
                <button
                  type="button"
                  className={styles.button}
                  aria-disabled={busy !== null}
                  onClick={() => askAgain(refund.id)}
                >
                  {busy === refund.id ? t('asking') : t('askAgain')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <h3>{t('events')}</h3>
      {payment.events.length === 0 ? (
        <p className={styles.hint}>{t('noEvents')}</p>
      ) : (
        <ul className={local.records}>
          {payment.events.map((event) => {
            const type = known(EVENT_TYPES, event.type);
            const outcome = known(OUTCOMES, event.outcome);
            return (
              <li key={event.id}>
                <p className={local.line}>
                  <strong>{type ? t(`eventType.${type}`) : event.type}</strong>
                  <span className={styles.chip}>
                    {outcome ? t(`outcome.${outcome}`) : (event.outcome ?? t('unprocessed'))}
                  </span>
                  {event.amountMinor !== null && <span>{formatMinor(event.amountMinor)}</span>}
                </p>
                <p className={`${local.line} ${styles.hint}`}>
                  {[
                    formatDateTime(event.receivedAt),
                    t('attempts', { count: event.attempts }),
                  ].join(' · ')}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {canRefund && (
        <>
          <RefundDialog
            open={dialog === 'refund'}
            paymentId={payment.id}
            remaining={totals.remaining}
            requestFor={(body) => keys.request(payment, body)}
            onClose={() => setDialog(null)}
            onSettled={(request: RefundRequest, refund) => {
              keys.answered(payment.id, request.body);
              setDialog(null);
              onSettled(refund);
            }}
            onStale={onStale}
          />
          <ResolveDialog
            open={dialog === 'resolve'}
            paymentId={payment.id}
            onClose={() => setDialog(null)}
            onResolved={(status) => {
              setDialog(null);
              onDone({ tone: 'ok', text: t('resolved', { status: t(`status.${status}`) }) });
            }}
            onStale={onStale}
          />
        </>
      )}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
