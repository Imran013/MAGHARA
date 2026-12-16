// Payment contracts (backlog S6.1-S6.5). Framework-free: safe to import from client code.
import { z } from 'zod';
import type { PublicMoney } from './catalog-public';
import { orderNumberParams, type OrderStatus, type PaymentStatus } from './orders';
import { MAX_ADMIN_PAGE } from './staff-admin';

export const SANDBOX_DECISIONS = ['approve', 'decline', 'cancel', 'timeout'] as const;
export type SandboxDecision = (typeof SANDBOX_DECISIONS)[number];

export const sandboxPaymentParams = z.strictObject({ paymentId: z.uuid() });
export const sandboxDecisionBody = z.strictObject({ decision: z.enum(SANDBOX_DECISIONS) });
export const webhookParams = z.strictObject({ provider: z.string().max(40) });
export const retryPaymentBody = z.strictObject({});
export const reconcileBody = z.strictObject({});
export const reaskRefundParams = z.strictObject({ id: z.uuid(), refundId: z.uuid() });
export const reaskRefundBody = z.strictObject({});

export const refundBody = z.strictObject({
  amountMinor: z.int().min(1).max(1_000_000_000_000),
  reason: z.string().trim().min(1).max(300),
});
export type RefundBody = z.output<typeof refundBody>;

export const resolvePaymentBody = z.strictObject({
  to: z.enum(['paid', 'failed']),
  reason: z.string().trim().min(1).max(300),
});
export type ResolvePaymentBody = z.output<typeof resolvePaymentBody>;

export const adminPaymentListQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.int().min(1).max(MAX_ADMIN_PAGE))
    .optional(),
  cursor: z.string().min(1).max(512).optional(),
  status: z
    .enum([
      'pending',
      'paid',
      'failed',
      'cancelled',
      'partially_refunded',
      'refunded',
      'failed_verification',
    ])
    .optional(),
  /** `true` keeps orders with an open (unresolved) review flag, `false` the rest. */
  reviewFlagged: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  orderNumber: orderNumberParams.shape.orderNumber.optional(),
});
export type AdminPaymentListQuery = z.output<typeof adminPaymentListQuery>;

/** A row of `GET /admin/payments`; carries no customer data. */
export interface AdminPaymentListItem {
  readonly id: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly orderStatus: OrderStatus;
  /** Set only while the order's review flag is open. */
  readonly reviewReason: 'late_payment' | 'duplicate_payment' | null;
  readonly provider: string;
  readonly status: PaymentStatus;
  readonly isTest: boolean;
  readonly amount: PublicMoney;
  readonly refunded: PublicMoney;
  readonly initiatedAt: string;
  readonly paidAt: string | null;
  readonly completedAt: string | null;
}

export interface SandboxPaymentView {
  readonly orderNumber: string;
  readonly status: PaymentStatus;
  readonly amount: PublicMoney;
}

export interface RefundView {
  readonly id: string;
  readonly amount: PublicMoney;
  readonly reason: string;
  readonly mode: 'provider' | 'manual';
  /** `succeeded` in `provider` mode means the provider confirmed it. */
  readonly status: 'pending' | 'succeeded' | 'failed';
  readonly staffUserId: string;
  readonly createdAt: string;
  readonly completedAt: string | null;
}

export interface PaymentEventView {
  readonly id: string;
  readonly type: string;
  readonly amountMinor: number | null;
  readonly occurredAt: string | null;
  readonly receivedAt: string;
  readonly outcome: string | null;
  readonly attempts: number;
}

export interface AdminPaymentView {
  readonly id: string;
  readonly provider: string;
  readonly providerRef: string | null;
  readonly method: string;
  readonly status: PaymentStatus;
  readonly isTest: boolean;
  readonly amount: PublicMoney;
  readonly refunded: PublicMoney;
  readonly initiatedAt: string;
  readonly paidAt: string | null;
  readonly events: readonly PaymentEventView[];
  readonly refunds: readonly RefundView[];
}
