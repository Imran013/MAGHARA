'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { AdminOrderDetailView } from '@/contracts/orders';
import { ErrorState, LoadingRows } from '../admin-states';
import { formatMinor } from '../catalog/money';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import { DeliveryPanel } from './DeliveryPanel';
import { NoteForm, OrderActionDialog, type OrderAction } from './OrderActionDialog';
import { availableActions, ORDERS_PATH } from './orders-view';
import styles from '../Admin.module.css';
import local from './Orders.module.css';

export interface OrderPermissions {
  update: boolean;
  cancel: boolean;
  payments: boolean;
  delivery?: boolean;
}

/** One order: summary, lines, payments, timeline and internal notes, with permission-gated actions. */
export function OrderDetail({ id, can }: { id: string; can: OrderPermissions }) {
  const t = useTranslations('admin.orders');
  const query = useAdminQuery<AdminOrderDetailView>(`${ORDERS_PATH}/${id}`);
  const [action, setAction] = useState<OrderAction | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);

  // The button that started an action may be gone after the reload: land on the result message.
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  const result = query.result;
  const order = result?.ok ? result.data : null;

  function done(text: string) {
    setMessage(text);
    query.reload();
  }

  return (
    <section className={styles.page} aria-labelledby="order-title">
      <div>
        <Link href="/admin/siferisler" className={styles.cellLink}>
          {t('back')}
        </Link>
      </div>

      {result === null && <LoadingRows rows={6} />}
      {result && !result.ok && result.status === 404 && (
        <>
          <h1 id="order-title" className={styles.title}>
            {t('notFoundTitle')}
          </h1>
          <p role="status" className={styles.notice}>
            {t('notFound')}
          </p>
        </>
      )}
      {result && !result.ok && result.status !== 404 && (
        <ErrorState failure={result} onRetry={query.reload} />
      )}

      {message && (
        <p ref={messageRef} role="status" tabIndex={-1} className={styles.notice}>
          {message}
        </p>
      )}

      {order && (
        <>
          <div className={styles.header}>
            <h1 id="order-title" className={styles.title}>
              {t('orderTitle', { number: order.orderNumber })}
            </h1>
          </div>
          <Summary order={order} />
          <Actions order={order} can={can} onAction={setAction} />
          {can.delivery && order.delivery && <DeliveryPanel order={order} onDone={done} />}
          <Lines order={order} />
          <Payments order={order} canOpen={can.payments} />
          <Timeline order={order} />
          <Notes order={order} canAdd={can.update} onAdded={() => done(t('noteAdded'))} />
          <OrderActionDialog
            action={action}
            orderId={order.id}
            onClose={() => setAction(null)}
            onStale={query.reload}
            onDone={(finished) => {
              setAction(null);
              done(t(`done.${finished.kind === 'transition' ? finished.to : finished.kind}`));
            }}
          />
        </>
      )}
    </section>
  );
}

function Summary({ order }: { order: AdminOrderDetailView }) {
  const t = useTranslations('admin.orders');
  const address = order.address;
  const none = t('none');
  return (
    <div className={local.panel}>
      <h2>{t('summary')}</h2>
      <dl className={local.facts}>
        <div>
          <dt>{t('colStatus')}</dt>
          <dd>{t(`status.${order.status}`)}</dd>
        </div>
        <div>
          <dt>{t('colPayment')}</dt>
          <dd>{t(`paymentStatus.${order.paymentStatus}`)}</dd>
        </div>
        <div>
          <dt>{t('colDelivery')}</dt>
          <dd>{t(`deliveryStatus.${order.deliveryStatus}`)}</dd>
        </div>
        <div>
          <dt>{t('colPlaced')}</dt>
          <dd>{formatDateTime(order.placedAt, false)}</dd>
        </div>
        <div>
          <dt>{t('contactName')}</dt>
          <dd>{order.contact.name ?? t('anonymised')}</dd>
        </div>
        <div>
          <dt>{t('contactEmail')}</dt>
          <dd>{order.contact.email ?? none}</dd>
        </div>
        <div>
          <dt>{t('contactPhone')}</dt>
          <dd>{order.contact.phone ?? none}</dd>
        </div>
        <div>
          <dt>{t('deliveryMethod')}</dt>
          <dd>
            {order.delivery
              ? `${order.delivery.method} (${t(`deliveryType.${order.delivery.type}`)})`
              : none}
          </dd>
        </div>
        {order.delivery?.pickupPoint && (
          <div>
            <dt>{t('pickupPoint')}</dt>
            <dd>
              {[order.delivery.pickupPoint.name, order.delivery.pickupPoint.address]
                .filter(Boolean)
                .join(', ')}
            </dd>
          </div>
        )}
        {address && (
          <div>
            <dt>{t('address')}</dt>
            <dd>
              {[
                address.recipientName,
                address.city,
                address.district,
                address.streetLine,
                address.building,
                address.apartment,
                address.phone,
              ]
                .filter(Boolean)
                .join(', ') || none}
            </dd>
          </div>
        )}
        {address?.notes && (
          <div>
            <dt>{t('addressNotes')}</dt>
            <dd className={local.text}>{address.notes}</dd>
          </div>
        )}
        {order.cancelReason && (
          <div>
            <dt>{t('cancelReason')}</dt>
            <dd className={local.text}>{order.cancelReason}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function Actions({
  order,
  can,
  onAction,
}: {
  order: AdminOrderDetailView;
  can: OrderPermissions;
  onAction: (action: OrderAction) => void;
}) {
  const t = useTranslations('admin.orders');
  const allowed = availableActions(order);
  const reasonLabel = (reason: string) =>
    reason === 'late_payment' ? t('review.late_payment') : t('review.duplicate_payment');
  const reviewOpen = order.review !== null && !order.review.resolved;
  const showReinstate = can.update && allowed.reinstate;
  const showResolve = can.update && allowed.resolve;
  const showTransition = can.update && allowed.transition !== null;
  const showCancel = can.cancel && allowed.cancel;
  return (
    <>
      {reviewOpen && order.review && (
        <div className={local.banner} role="group" aria-labelledby="order-review-title">
          <p id="order-review-title">
            <strong>{t('reviewTitle')}</strong>{' '}
            <span className={styles.chip}>{reasonLabel(order.review.reason)}</span>
          </p>
          <p>{t(order.review.reason === 'late_payment' ? 'reviewLate' : 'reviewOther')}</p>
          {(showReinstate || showResolve) && (
            <div className={styles.actions}>
              {showReinstate && (
                <button
                  type="button"
                  className={`${styles.button} ${styles.primary}`}
                  onClick={() => onAction({ kind: 'reinstate' })}
                >
                  {t('action.reinstate.open')}
                </button>
              )}
              {showResolve && (
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => onAction({ kind: 'resolve' })}
                >
                  {t('action.resolve.open')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {(showTransition || showCancel) && (
        <div className={styles.actions}>
          {showTransition && allowed.transition && (
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              onClick={() => onAction({ kind: 'transition', to: allowed.transition! })}
            >
              {t(`action.${allowed.transition}.open`)}
            </button>
          )}
          {showCancel && (
            <button
              type="button"
              className={`${styles.button} ${styles.danger}`}
              onClick={() => onAction({ kind: 'cancel' })}
            >
              {t('action.cancel.open')}
            </button>
          )}
        </div>
      )}
    </>
  );
}

function Lines({ order }: { order: AdminOrderDetailView }) {
  const t = useTranslations('admin.orders');
  const totals = order.totals;
  return (
    <div className={local.panel}>
      <h2>{t('lines')}</h2>
      <ul className={local.records}>
        {order.lines.map((line, index) => (
          <li key={`${line.sku}-${index}`}>
            <p className={local.line}>
              <strong>{line.name}</strong>
              <span className={local.muted}>{line.sku}</span>
              <span>{`${line.quantity} \u00d7 ${formatMinor(line.unitPrice.amountMinor)}`}</span>
              <span>{formatMinor(line.lineTotal.amountMinor)}</span>
            </p>
            {line.children.length > 0 && (
              <ul className={local.children}>
                {line.children.map((child, i) => (
                  <li key={`${child.sku}-${i}`}>
                    {`${child.name} (${child.sku}) \u00d7 ${child.quantity}`}
                  </li>
                ))}
              </ul>
            )}
            {line.giftMessage && (
              <p className={local.text}>
                <span className={local.muted}>{`${t('giftMessage')}: `}</span>
                {line.giftMessage}
              </p>
            )}
          </li>
        ))}
      </ul>
      <dl className={local.totals}>
        <div>
          <dt>{t('subtotal')}</dt>
          <dd>{formatMinor(totals.subtotal.amountMinor)}</dd>
        </div>
        <div>
          <dt>{t('discount')}</dt>
          <dd>{formatMinor(totals.discount.amountMinor)}</dd>
        </div>
        <div>
          <dt>{t('deliveryFee')}</dt>
          <dd>{formatMinor(totals.delivery.amountMinor)}</dd>
        </div>
        <div>
          <dt>{t('tax')}</dt>
          <dd>{formatMinor(totals.tax.amountMinor)}</dd>
        </div>
        <div className={local.grand}>
          <dt>{t('colTotal')}</dt>
          <dd>{formatMinor(totals.total.amountMinor)}</dd>
        </div>
      </dl>
    </div>
  );
}

function Payments({ order, canOpen }: { order: AdminOrderDetailView; canOpen: boolean }) {
  const t = useTranslations('admin.orders');
  return (
    <div className={local.panel}>
      <h2>{t('payments')}</h2>
      {order.payments.length === 0 ? (
        <p className={local.muted}>{t('noPayments')}</p>
      ) : (
        <ul className={local.records}>
          {order.payments.map((payment) => (
            <li key={payment.id}>
              <p className={local.line}>
                <strong>{t(`paymentStatus.${payment.status}`)}</strong>
                <span>{payment.method}</span>
                <span>{formatMinor(payment.amount.amountMinor)}</span>
                {payment.refunded.amountMinor > 0 && (
                  <span>
                    {t('refunded', { amount: formatMinor(payment.refunded.amountMinor) })}
                  </span>
                )}
                <span className={local.muted}>{formatDateTime(payment.initiatedAt, false)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
      {canOpen && (
        <div>
          <Link href={`/admin/odenisler/${order.orderNumber}`} className={styles.cellLink}>
            {t('openPayments')}
          </Link>
        </div>
      )}
    </div>
  );
}

const KIND_NAMESPACE = {
  order: 'status',
  payment: 'paymentStatus',
  delivery: 'deliveryStatus',
} as const;

function Timeline({ order }: { order: AdminOrderDetailView }) {
  const t = useTranslations('admin.orders');
  const label = (kind: keyof typeof KIND_NAMESPACE, value: string) => {
    const key = `${KIND_NAMESPACE[kind]}.${value}` as 'status.confirmed';
    return t.has(key) ? t(key) : value;
  };
  return (
    <div className={local.panel}>
      <h2>{t('timeline')}</h2>
      <ol className={local.records}>
        {order.timeline.map((event, index) => (
          <li key={`${event.at}-${index}`}>
            <p className={local.line}>
              <strong>
                {event.from ? `${label(event.kind, event.from)} \u2192 ` : ''}
                {label(event.kind, event.status)}
              </strong>
              <span className={local.muted}>{t(`kind.${event.kind}`)}</span>
              <span className={local.muted}>{formatDateTime(event.at)}</span>
            </p>
            <p className={local.line}>
              <span>
                {t(`actor.${event.actorType}`)}
                {event.actorId && event.actorType === 'staff'
                  ? ` (${event.actorId.slice(0, 8)})`
                  : ''}
              </span>
              {!event.customerVisible && <span className={styles.chip}>{t('hidden')}</span>}
            </p>
            {event.reason && <p className={local.text}>{event.reason}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Notes({
  order,
  canAdd,
  onAdded,
}: {
  order: AdminOrderDetailView;
  canAdd: boolean;
  onAdded: () => void;
}) {
  const t = useTranslations('admin.orders');
  return (
    <div className={local.panel}>
      <h2>{t('notes')}</h2>
      <p className={local.muted}>{t('notesHint')}</p>
      {canAdd && <NoteForm orderId={order.id} onAdded={onAdded} />}
      {order.notes.length === 0 ? (
        <p className={local.muted}>{t('noNotes')}</p>
      ) : (
        <ul className={local.records}>
          {order.notes.map((note) => (
            <li key={note.id}>
              <p className={local.line}>
                <strong>{note.authorName}</strong>
                <span className={local.muted}>{formatDateTime(note.createdAt, false)}</span>
              </p>
              <p className={local.text}>{note.body}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
