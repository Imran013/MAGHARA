import 'server-only';
import type { DeliveryProgressStatus, OrderStatus, PaymentStatus } from '@/contracts/orders';
import { AppError } from '../shared';

/**
 * The single implementation of the order, payment and delivery state machines (domain-model.md §4).
 * The database `status_transitions` table is the backstop; the conditions below live only here.
 */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  pending_payment: ['confirmed', 'expired', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['completed', 'cancelled'],
  completed: [],
  // Reinstatement only (ADR-017).
  expired: ['confirmed'],
  cancelled: ['confirmed'],
};

export const PAYMENT_TRANSITIONS: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = {
  initiated: ['pending', 'paid', 'failed', 'cancelled', 'expired', 'failed_verification'],
  pending: ['paid', 'failed', 'cancelled', 'expired', 'failed_verification'],
  paid: ['partially_refunded', 'refunded'],
  partially_refunded: ['refunded'],
  refunded: [],
  // Staff resolution (ADR-017).
  failed_verification: ['paid', 'failed'],
  // Late success (ADR-017).
  expired: ['paid', 'failed_verification'],
  cancelled: ['paid', 'failed_verification'],
  failed: ['paid', 'failed_verification'],
};

export const DELIVERY_TRANSITIONS: Readonly<
  Record<DeliveryProgressStatus, readonly DeliveryProgressStatus[]>
> = {
  not_started: ['preparing'],
  preparing: ['out_for_delivery', 'ready_for_pickup'],
  out_for_delivery: ['delivered', 'failed_attempt'],
  failed_attempt: ['out_for_delivery', 'returned'],
  ready_for_pickup: ['delivered'],
  delivered: [],
  returned: [],
};

const forbidden = () =>
  new AppError('invalid-state-transition', 'This status change is not allowed.');

export interface ReinstatementFacts {
  readonly reviewReason: string | null;
  readonly paymentStatus: PaymentStatus;
}

export function assertOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
  facts?: ReinstatementFacts,
): void {
  if (!ORDER_TRANSITIONS[from].includes(to)) throw forbidden();
  const reinstating = from === 'expired' || from === 'cancelled';
  if (reinstating && !(facts?.reviewReason === 'late_payment' && facts.paymentStatus === 'paid')) {
    throw forbidden();
  }
}

export function assertPaymentTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (!PAYMENT_TRANSITIONS[from].includes(to)) throw forbidden();
}

export function assertDeliveryTransition(
  from: DeliveryProgressStatus,
  to: DeliveryProgressStatus,
  order: { readonly type: 'courier' | 'pickup'; readonly status: OrderStatus },
): void {
  if (!DELIVERY_TRANSITIONS[from].includes(to)) throw forbidden();
  if (order.status !== 'confirmed' && order.status !== 'processing') throw forbidden();
  if (to === 'ready_for_pickup' && order.type !== 'pickup') throw forbidden();
  if (to === 'out_for_delivery' && order.type !== 'courier') throw forbidden();
}

/** Delivery steps `assertDeliveryTransition` would accept now. */
export function allowedDeliveryNext(
  from: DeliveryProgressStatus,
  order: { readonly type: 'courier' | 'pickup'; readonly status: OrderStatus },
): DeliveryProgressStatus[] {
  return DELIVERY_TRANSITIONS[from].filter((to) => {
    try {
      assertDeliveryTransition(from, to, order);
      return true;
    } catch {
      return false;
    }
  });
}
