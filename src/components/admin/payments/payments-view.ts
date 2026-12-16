// Pure helpers for the admin payment screens. No React, no I/O.
import { orderNumberParams, PAYMENT_STATUSES, type PaymentStatus } from '@/contracts/orders';
import {
  adminPaymentListQuery,
  type AdminPaymentView,
  type RefundBody,
} from '@/contracts/payments';

export const PAYMENTS_PATH = '/api/v1/admin/payments';

/** Statuses the list endpoint accepts as a filter (no `initiated` / `expired`). */
export const FILTER_STATUSES = adminPaymentListQuery.shape.status.unwrap().options;

export interface PaymentFilters {
  status: (typeof FILTER_STATUSES)[number] | null;
  review: 'true' | 'false' | null;
  orderNumber: string | null;
}

/** URL -> filters. Malformed values are dropped so a hand-edited URL never causes a 422. */
export function parsePaymentFilters(params: { get(key: string): string | null }): PaymentFilters {
  const status = params.get('status');
  const review = params.get('reviewFlagged');
  const order = params.get('orderNumber');
  return {
    status: FILTER_STATUSES.find((value) => value === status) ?? null,
    review: review === 'true' || review === 'false' ? review : null,
    orderNumber:
      order !== null && orderNumberParams.shape.orderNumber.safeParse(order).success ? order : null,
  };
}

export function paymentsListPath(filters: PaymentFilters, cursor: string | null): string {
  const query = new URLSearchParams();
  if (filters.status) query.set('status', filters.status);
  if (filters.review) query.set('reviewFlagged', filters.review);
  if (filters.orderNumber) query.set('orderNumber', filters.orderNumber);
  if (cursor) query.set('cursor', cursor);
  const text = query.toString();
  return text === '' ? PAYMENTS_PATH : `${PAYMENTS_PATH}?${text}`;
}

export const isPaymentStatus = (value: string): value is PaymentStatus =>
  (PAYMENT_STATUSES as readonly string[]).includes(value);

/**
 * Qepik split of an attempt. The API's `refunded` also reserves pending (unconfirmed) refunds, so
 * confirmed and pending are summed from the refund rows.
 */
export function refundTotals(payment: AdminPaymentView) {
  const sum = (status: 'succeeded' | 'pending') =>
    payment.refunds
      .filter((refund) => refund.status === status)
      .reduce((total, refund) => total + refund.amount.amountMinor, 0);
  return {
    confirmed: sum('succeeded'),
    pending: sum('pending'),
    remaining: Math.max(0, payment.amount.amountMinor - payment.refunded.amountMinor),
  };
}

/** A refund request as sent: repeating it with the same key can never refund twice. */
export interface RefundRequest {
  body: RefundBody;
  key: string;
}

/**
 * Idempotency keys of refund submits that got no answer, one per distinct request. A key is only
 * for retrying that submit: it is dropped once answered, or once its refund is on screen when the
 * refund dialog is opened again (never while the dialog is open, where a submit is a retry).
 */
export function createRefundKeys() {
  const sent = new Map<
    string,
    { paymentId: string; body: RefundBody; key: string; seen: string[] }
  >();
  const id = (paymentId: string, body: RefundBody) =>
    JSON.stringify([paymentId, body.amountMinor, body.reason]);
  return {
    request(payment: AdminPaymentView, body: RefundBody): RefundRequest {
      const signature = id(payment.id, body);
      const entry = sent.get(signature) ?? {
        paymentId: payment.id,
        body,
        key: crypto.randomUUID(),
        seen: payment.refunds.map((refund) => refund.id),
      };
      sent.set(signature, entry);
      return { body, key: entry.key };
    },
    answered(paymentId: string, body: RefundBody): void {
      sent.delete(id(paymentId, body));
    },
    dialogOpened(payment: AdminPaymentView): void {
      for (const [signature, entry] of sent) {
        const landed = payment.refunds.some(
          (refund) =>
            !entry.seen.includes(refund.id) &&
            refund.amount.amountMinor === entry.body.amountMinor &&
            refund.reason === entry.body.reason,
        );
        if (entry.paymentId === payment.id && landed) sent.delete(signature);
      }
    },
  };
}

export function canRefundPayment(payment: AdminPaymentView): boolean {
  return (
    (payment.status === 'paid' || payment.status === 'partially_refunded') &&
    refundTotals(payment).remaining > 0
  );
}
