// Pure helpers for the admin order screens. No React, no I/O.
import {
  adminOrderListQuery,
  type AdminOrderDetailView,
  type DeliveryProgressStatus,
  type OrderStatus,
  type PaymentStatus,
} from '@/contracts/orders';

export const ORDERS_PATH = '/api/v1/admin/orders';
export const PAGE_SIZE = 24;

const shape = adminOrderListQuery.shape;
export const ORDER_FILTER_STATUSES = shape.status.unwrap().options;
export const PAYMENT_FILTER_STATUSES = shape.payment.unwrap().options;
export const DELIVERY_FILTER_STATUSES = shape.delivery.unwrap().options;

export interface OrderFilters {
  status: OrderStatus | null;
  payment: PaymentStatus | null;
  delivery: DeliveryProgressStatus | null;
  from: string | null;
  to: string | null;
  orderNumber: string | null;
  customer: string | null;
  review: boolean;
}

export const EMPTY_FILTERS: OrderFilters = {
  status: null,
  payment: null,
  delivery: null,
  from: null,
  to: null,
  orderNumber: null,
  customer: null,
  review: false,
};

const pick = <T extends string>(list: readonly T[], value: string | null): T | null =>
  list.find((item) => item === value) ?? null;

const day = (value: string | null): string | null =>
  value !== null && shape.from.safeParse(value).success ? value : null;

/** URL -> filters. Malformed values are dropped so a hand-edited URL never causes a 422. */
export function parseOrderFilters(params: { get(key: string): string | null }): OrderFilters {
  const orderNumber = params.get('orderNumber')?.trim() ?? '';
  const customer = params.get('customer')?.trim() ?? '';
  const from = day(params.get('from'));
  const to = day(params.get('to'));
  const inverted = from !== null && to !== null && from > to;
  return {
    status: pick(ORDER_FILTER_STATUSES, params.get('status')),
    payment: pick(PAYMENT_FILTER_STATUSES, params.get('payment')),
    delivery: pick(DELIVERY_FILTER_STATUSES, params.get('delivery')),
    from: inverted ? null : from,
    to: inverted ? null : to,
    orderNumber: shape.orderNumber.safeParse(orderNumber).success ? orderNumber : null,
    customer: shape.customer.safeParse(customer).success ? customer : null,
    review: params.get('review') === 'open',
  };
}

export function hasFilters(filters: OrderFilters): boolean {
  return Object.values(filters).some((value) => value !== null && value !== false);
}

export function ordersListPath(filters: OrderFilters, cursor: string | null): string {
  const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (filters.status) query.set('status', filters.status);
  if (filters.payment) query.set('payment', filters.payment);
  if (filters.delivery) query.set('delivery', filters.delivery);
  if (filters.from) query.set('from', filters.from);
  if (filters.to) query.set('to', filters.to);
  if (filters.orderNumber) query.set('orderNumber', filters.orderNumber);
  if (filters.customer) query.set('customer', filters.customer);
  if (filters.review) query.set('review', 'open');
  if (cursor) query.set('cursor', cursor);
  return `${ORDERS_PATH}?${query.toString()}`;
}

/** Filters -> URL search updates (null removes the key). */
export function filterUpdates(filters: OrderFilters): Record<string, string | null> {
  return {
    status: filters.status,
    payment: filters.payment,
    delivery: filters.delivery,
    from: filters.from,
    to: filters.to,
    orderNumber: filters.orderNumber,
    customer: filters.customer,
    review: filters.review ? 'open' : null,
  };
}

export type OrderActions = {
  /** Next manual step, or null when the state machine offers none. */
  transition: 'processing' | 'completed' | null;
  cancel: boolean;
  reinstate: boolean;
  resolve: boolean;
};

/** Which actions the state allows (the API checks again); permissions are applied by the caller. */
export function availableActions(order: AdminOrderDetailView): OrderActions {
  const reviewOpen = order.review !== null && !order.review.resolved;
  return {
    transition:
      order.status === 'confirmed'
        ? 'processing'
        : order.status === 'processing'
          ? 'completed'
          : null,
    cancel:
      order.status === 'pending_payment' ||
      order.status === 'confirmed' ||
      order.status === 'processing',
    reinstate:
      reviewOpen &&
      order.review?.reason === 'late_payment' &&
      order.paymentStatus === 'paid' &&
      (order.status === 'cancelled' || order.status === 'expired'),
    resolve: reviewOpen,
  };
}

/** Length check on the trimmed text, as the server does. */
export function textError(
  value: string,
  min: number,
  max: number,
): 'required' | 'short' | 'long' | null {
  const length = value.trim().length;
  if (length === 0 && min > 0) return 'required';
  if (length < min) return 'short';
  if (length > max) return 'long';
  return null;
}
