// Order status and shipment contracts (backlog S5.5, S5.6). Framework-free.
import { z } from 'zod';
import type { PublicMoney } from './catalog-public';
import { customerPhone } from './customer-auth';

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

export const DEFAULT_ORDER_PAGE = 24;
export const MAX_ORDER_PAGE = 100;

export const orderListQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.int().min(1).max(MAX_ORDER_PAGE))
    .optional(),
  cursor: z.string().min(1).max(512).optional(),
});
export type OrderListQuery = z.output<typeof orderListQuery>;

/** Guest lookup: the order number plus exactly one of the contact values given at checkout. */
export const orderLookupBody = z
  .strictObject({
    orderNumber: orderNumberParams.shape.orderNumber,
    email: z.string().trim().pipe(z.email().max(254)).optional(),
    phone: customerPhone.optional(),
  })
  .refine((v) => (v.email === undefined) !== (v.phone === undefined), {
    message: 'exactly_one_contact',
    path: ['email'],
  });
export type OrderLookupBody = z.output<typeof orderLookupBody>;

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

export interface OrderSummaryView extends OrderStatusView {
  readonly placedAt: string;
}

export interface OrderDetailView extends OrderSummaryView {
  /** `true` for a lookup token: names and address are partly hidden; phone, email and gift messages are `null`. */
  readonly masked: boolean;
  readonly totals: {
    readonly subtotal: PublicMoney;
    readonly discount: PublicMoney;
    readonly delivery: PublicMoney;
    readonly tax: PublicMoney;
    readonly total: PublicMoney;
  };
  readonly lines: readonly {
    readonly type: 'variant' | 'custom_box' | 'gift_box';
    readonly name: string;
    readonly sku: string;
    readonly unitPrice: PublicMoney;
    readonly quantity: number;
    readonly lineTotal: PublicMoney;
    readonly giftMessage: string | null;
    readonly children: readonly {
      readonly name: string;
      readonly sku: string;
      readonly quantity: number;
    }[];
  }[];
  readonly delivery: {
    readonly type: 'courier' | 'pickup';
    readonly method: string;
    readonly pickupPoint: { readonly name: string; readonly address: string | null } | null;
  } | null;
  /** `null` fields: anonymised order. */
  readonly contact: {
    readonly name: string | null;
    readonly email: string | null;
    readonly phone: string | null;
  };
  readonly address: {
    readonly recipientName: string | null;
    readonly phone: string | null;
    readonly city: string | null;
    readonly district: string | null;
    readonly streetLine: string | null;
    readonly building: string | null;
    readonly apartment: string | null;
    readonly notes: string | null;
  } | null;
  /** Customer-visible status events, oldest first. No actor or staff reason. */
  readonly timeline: readonly {
    readonly kind: 'order' | 'payment' | 'delivery';
    readonly status: string;
    readonly at: string;
  }[];
}
