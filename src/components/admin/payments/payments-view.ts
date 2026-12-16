// Pure helpers for the admin payment screens. No React, no I/O.
import { orderNumberParams, PAYMENT_STATUSES, type PaymentStatus } from '@/contracts/orders';
import { adminPaymentListQuery, type AdminPaymentView } from '@/contracts/payments';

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

export function canRefundPayment(payment: AdminPaymentView): boolean {
  return (
    (payment.status === 'paid' || payment.status === 'partially_refunded') &&
    refundTotals(payment).remaining > 0
  );
}
