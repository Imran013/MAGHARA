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

/** Free-text delivery note shown to the buyer; trimmed, empty clears it. */
export const shipmentUpdateBody = z.strictObject({
  trackingNote: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .transform((v) => (v === null || v === '' ? null : v)),
});
export type ShipmentUpdateBody = z.output<typeof shipmentUpdateBody>;

export interface ShipmentUpdateResult {
  readonly orderId: string;
  readonly trackingNote: string | null;
}

/** Staff orders list (S7.4). `customer` matches contact name, email or phone; `orderNumber` is a prefix. */
const adminLimit = z
  .string()
  .regex(/^\d{1,3}$/)
  .transform(Number)
  .pipe(z.int().min(1).max(200))
  .optional();
const isoDay = z.iso.date();
export const adminOrderListQuery = z
  .strictObject({
    limit: adminLimit,
    cursor: z.string().min(1).max(512).optional(),
    status: z.enum(ORDER_STATUSES).optional(),
    payment: z.enum(PAYMENT_STATUSES).optional(),
    delivery: z.enum(DELIVERY_PROGRESS_STATUSES).optional(),
    from: isoDay.optional(),
    to: isoDay.optional(),
    orderNumber: z.string().trim().min(1).max(40).optional(),
    customer: z.string().trim().min(2).max(100).optional(),
    review: z.literal('open').optional(),
  })
  .refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, {
    message: 'range',
    path: ['to'],
  });
export type AdminOrderListQuery = z.output<typeof adminOrderListQuery>;

/** Manual steps only; delivery steps move the order too, payment confirms it, cancel has its own route. */
export const MANUAL_ORDER_TARGETS = ['processing', 'completed'] as const;
export const adminOrderTransitionBody = z.strictObject({
  to: z.enum(ORDER_STATUSES),
  reason: z.string().trim().min(1).max(300).optional(),
});
export type AdminOrderTransitionBody = z.output<typeof adminOrderTransitionBody>;

export const adminOrderCancelBody = z.strictObject({
  reason: z.string().trim().min(3).max(300),
});
export type AdminOrderCancelBody = z.output<typeof adminOrderCancelBody>;

export const adminOrderNoteBody = z.strictObject({ body: z.string().trim().min(1).max(2000) });
export type AdminOrderNoteBody = z.output<typeof adminOrderNoteBody>;

export const adminOrderReinstateBody = z.strictObject({
  reason: z.string().trim().min(3).max(300).optional(),
});
export type AdminOrderReinstateBody = z.output<typeof adminOrderReinstateBody>;

export const adminOrderReviewResolveBody = z.strictObject({
  note: z.string().trim().min(1).max(2000),
});
export type AdminOrderReviewResolveBody = z.output<typeof adminOrderReviewResolveBody>;

export interface AdminOrderNoteView {
  readonly id: string;
  readonly body: string;
  readonly authorId: string;
  readonly authorName: string;
  readonly createdAt: string;
}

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
    readonly status: DeliveryProgressStatus;
    readonly trackingNote: string | null;
    readonly preparingAt: string | null;
    readonly outForDeliveryAt: string | null;
    readonly readyAt: string | null;
    readonly deliveredAt: string | null;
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

export interface AdminOrderListItem extends OrderSummaryView {
  readonly id: string;
  readonly customerName: string | null;
  readonly reviewOpen: boolean;
}

export interface AdminOrderPaymentSummary {
  readonly id: string;
  readonly method: string;
  readonly status: PaymentStatus;
  readonly amount: PublicMoney;
  readonly refunded: PublicMoney;
  readonly initiatedAt: string;
}

export interface AdminOrderDetailView extends Omit<OrderDetailView, 'masked' | 'timeline'> {
  readonly id: string;
  readonly version: number;
  readonly cancelReason: string | null;
  /** Order holds age-restricted goods; delivery needs an age check (ADR-022). */
  readonly requiresAgeCheck: boolean;
  /** Delivery steps staff may take now (type and order status already applied). */
  readonly allowedNext: readonly DeliveryProgressStatus[];
  readonly review: { readonly reason: string; readonly resolved: boolean } | null;
  readonly payments: readonly AdminOrderPaymentSummary[];
  /** Internal staff notes, newest first. Never part of a customer or guest view. */
  readonly notes: readonly AdminOrderNoteView[];
  readonly timeline: readonly {
    readonly kind: 'order' | 'payment' | 'delivery';
    readonly from: string | null;
    readonly status: string;
    readonly at: string;
    readonly actorType: 'customer' | 'staff' | 'system' | 'provider';
    readonly actorId: string | null;
    readonly reason: string | null;
    readonly customerVisible: boolean;
  }[];
}

export interface AdminOrderStatusResult {
  readonly orderId: string;
  readonly status: OrderStatus;
}
