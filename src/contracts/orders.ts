// Order status and shipment contracts (backlog S5.5, S5.6). Framework-free.
import { z } from 'zod';
import type { PublicMoney } from './catalog-public';

export const ORDER_STATUSES = [
  'pending_payment',
  'confirmed',
  'processing',
  'completed',
  'expired',
  'cancelled',
] as const;
export const PAYMENT_STATUSES = [
  'initiated',
  'pending',
  'paid',
  'failed',
  'cancelled',
  'expired',
  'partially_refunded',
  'refunded',
  'failed_verification',
] as const;
export const DELIVERY_PROGRESS_STATUSES = [
  'not_started',
  'preparing',
  'out_for_delivery',
  'delivered',
  'failed_attempt',
  'returned',
  'ready_for_pickup',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export type DeliveryProgressStatus = (typeof DELIVERY_PROGRESS_STATUSES)[number];

export const orderNumberParams = z.strictObject({
  orderNumber: z
    .string()
    .max(40)
    .regex(/^[A-Z]{1,8}-[0-9]{4}-[0-9]{6,}$/),
});

export const shipmentTransitionBody = z.strictObject({
  to: z.enum(DELIVERY_PROGRESS_STATUSES),
  /** Must be `true` to deliver an order that requires an age check. */
  ageCheckConfirmed: z.boolean().optional(),
});
export type ShipmentTransitionBody = z.output<typeof shipmentTransitionBody>;

export interface OrderStatusView {
  readonly orderNumber: string;
  readonly status: OrderStatus;
  readonly paymentStatus: PaymentStatus;
  readonly deliveryStatus: DeliveryProgressStatus;
  readonly total: PublicMoney;
}

export interface ShipmentTransitionResult {
  readonly orderId: string;
  readonly status: OrderStatus;
  readonly deliveryStatus: DeliveryProgressStatus;
}
