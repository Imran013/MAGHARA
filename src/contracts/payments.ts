// Payment contracts (backlog S6.1-S6.5). Framework-free: safe to import from client code.
import { z } from 'zod';
import type { PublicMoney } from './catalog-public';
import type { PaymentStatus } from './orders';

export const SANDBOX_DECISIONS = ['approve', 'decline', 'cancel', 'timeout'] as const;
export type SandboxDecision = (typeof SANDBOX_DECISIONS)[number];

export const sandboxPaymentParams = z.strictObject({ paymentId: z.uuid() });
export const sandboxDecisionBody = z.strictObject({ decision: z.enum(SANDBOX_DECISIONS) });
export const webhookParams = z.strictObject({ provider: z.string().max(40) });
export const retryPaymentBody = z.strictObject({});
export const reconcileBody = z.strictObject({});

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
