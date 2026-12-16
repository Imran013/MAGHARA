import 'server-only';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { orders, payments, refunds } from '@/db/schema';
import type { PaymentStatus } from '@/contracts/orders';
import { writeAudit, type AuditEntry } from '../audit';
import type { Db } from '../context';
import {
  assertPaymentTransition,
  confirmPaidOrder,
  recordStatusEvent,
  type StatusActor,
} from '../orders';
import { AppError } from '../shared';

/**
 * State changes of one payment and its order. Every caller holds the locks taken by
 * `lockPayment` (order first, then payment: the same order as expiry, so they cannot deadlock).
 */

export type PaymentRow = typeof payments.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;

export interface Settlement {
  readonly tx: Db;
  readonly order: OrderRow;
  readonly payment: PaymentRow;
  readonly actor: StatusActor;
  readonly now: Date;
  readonly logger: Logger;
}

export const OPEN: readonly string[] = ['initiated', 'pending'];
export const CAPTURED: readonly string[] = ['paid', 'partially_refunded', 'refunded'];

export async function lockPayment(tx: Db, paymentId: string) {
  const [ref] = await tx
    .select({ orderId: payments.orderId })
    .from(payments)
    .where(eq(payments.id, paymentId));
  if (!ref) throw new AppError('not-found', 'Not found.');
  const [order] = await tx.select().from(orders).where(eq(orders.id, ref.orderId)).for('update');
  const [payment] = await tx
    .select()
    .from(payments)
    .where(eq(payments.id, paymentId))
    .for('update');
  return { order: order!, payment: payment! };
}

export const auditActor = (actor: StatusActor): AuditEntry['actor'] =>
  actor.type === 'staff' || actor.type === 'customer'
    ? { type: actor.type, id: actor.id ?? null }
    : { type: actor.type };

export async function updatePayment(
  s: Settlement,
  set: Partial<typeof payments.$inferInsert>,
): Promise<void> {
  if (set.status && set.status !== s.payment.status) {
    assertPaymentTransition(s.payment.status as PaymentStatus, set.status as PaymentStatus);
  }
  await s.tx
    .update(payments)
    .set({ ...set, version: sql`${payments.version} + 1`, updatedAt: s.now })
    .where(eq(payments.id, s.payment.id));
}

const siblings = (s: Settlement) =>
  s.tx
    .select({ status: payments.status })
    .from(payments)
    .where(and(eq(payments.orderId, s.order.id), ne(payments.id, s.payment.id)));

/** `orders.payment_status` mirrors the attempt that matters; a side attempt never overwrites it. */
export async function mirrorStatus(s: Settlement, to: PaymentStatus): Promise<void> {
  const [current] = await s.tx
    .select({ status: orders.paymentStatus })
    .from(orders)
    .where(eq(orders.id, s.order.id));
  if (current!.status === to) return;
  const others = (await siblings(s)).map((p) => p.status);
  if (others.some((o) => CAPTURED.includes(o))) return;
  if (!CAPTURED.includes(to) && !OPEN.includes(to) && others.some((o) => OPEN.includes(o))) return;
  await s.tx
    .update(orders)
    .set({ paymentStatus: to, updatedAt: s.now })
    .where(eq(orders.id, s.order.id));
  await recordStatusEvent(s.tx, {
    orderId: s.order.id,
    kind: 'payment',
    from: current!.status,
    to,
    actor: s.actor,
    at: s.now,
  });
}

/** ADR-017: keeps the first open flag; a new problem reopens a resolved one. */
async function flagReview(s: Settlement, reason: 'late_payment' | 'duplicate_payment') {
  if (s.order.reviewRequiredAt === null || s.order.reviewResolvedAt !== null) {
    await s.tx
      .update(orders)
      .set({ reviewRequiredAt: s.now, reviewReason: reason, reviewResolvedAt: null })
      .where(eq(orders.id, s.order.id));
  }
  s.logger.warn(
    { event: `payment.${reason}`, paymentId: s.payment.id, orderId: s.order.id },
    'payment needs staff review',
  );
}

/** Money arrived. Confirms a waiting order; otherwise records it and flags the order. */
export async function markPaid(
  s: Settlement,
  occurredAt: Date | null,
): Promise<'applied' | 'late_success'> {
  await updatePayment(s, {
    status: 'paid',
    paidAt: s.now,
    completedAt: s.now,
    verifiedAmountMinor: s.payment.amountMinor,
    lastEventAt: occurredAt ?? s.payment.lastEventAt,
    failureReason: null,
  });
  if ((await siblings(s)).some((p) => CAPTURED.includes(p.status))) {
    await flagReview(s, 'duplicate_payment');
    return 'applied';
  }
  if (s.order.status === 'pending_payment') {
    await s.tx
      .update(payments)
      .set({ status: 'cancelled', completedAt: s.now, updatedAt: s.now })
      .where(
        and(
          eq(payments.orderId, s.order.id),
          ne(payments.id, s.payment.id),
          inArray(payments.status, [...OPEN]),
        ),
      );
    await mirrorStatus(s, 'paid');
    await confirmPaidOrder(s.tx, s.order, s.actor, s.now);
    return 'applied';
  }
  await mirrorStatus(s, 'paid');
  if (s.order.status === 'expired' || s.order.status === 'cancelled') {
    await flagReview(s, 'late_payment');
    return 'late_success';
  }
  await flagReview(s, 'duplicate_payment');
  return 'applied';
}

/** Amount or currency differs from the stored payment: never `paid` (SEC-71, ADR-017). */
export async function failVerification(s: Settlement): Promise<void> {
  s.logger.warn(
    { event: 'payment.amount_mismatch', paymentId: s.payment.id, orderId: s.order.id },
    'provider amount differs from the order',
  );
  if (CAPTURED.includes(s.payment.status) || s.payment.status === 'failed_verification') return;
  await updatePayment(s, { status: 'failed_verification', failureReason: 'amount_mismatch' });
  await mirrorStatus(s, 'failed_verification');
  await writeAudit(s.tx, {
    actor: auditActor(s.actor),
    action: 'payments.failed_verification',
    entityType: 'payment',
    entityId: s.payment.id,
    before: { status: s.payment.status },
    after: { status: 'failed_verification' },
  });
}

/**
 * Status after refunds: only confirmed money counts (pending reservations are subtracted). A fully
 * refunded payment also closes the order's open review (ADR-017).
 */
export async function settleRefunded(s: Settlement): Promise<void> {
  const [row] = await s.tx
    .select({ refunded: payments.refundedMinor, status: payments.status })
    .from(payments)
    .where(eq(payments.id, s.payment.id));
  const pending = await s.tx
    .select({ amount: refunds.amountMinor })
    .from(refunds)
    .where(and(eq(refunds.paymentId, s.payment.id), eq(refunds.status, 'pending')));
  const done = row!.refunded - pending.reduce((sum, r) => sum + r.amount, 0);
  const to: PaymentStatus =
    done >= s.payment.amountMinor ? 'refunded' : done > 0 ? 'partially_refunded' : 'paid';
  if (to === row!.status) return;
  await updatePayment({ ...s, payment: { ...s.payment, status: row!.status } }, { status: to });
  await mirrorStatus(s, to);
  if (to === 'refunded' && s.order.reviewRequiredAt !== null) {
    await s.tx.update(orders).set({ reviewResolvedAt: s.now }).where(eq(orders.id, s.order.id));
  }
}
