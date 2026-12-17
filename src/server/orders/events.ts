import 'server-only';
import { and, eq } from 'drizzle-orm';
import { emailOutbox, orderStatusEvents, orders } from '@/db/schema';
import type { OrderStatus } from '@/contracts/orders';
import type { Db } from '../context';
import { countRedemption, releaseRedemption } from '../promotions';
import { AppError } from '../shared';
import { assertOrderTransition, type ReinstatementFacts } from './state-machine';

export interface StatusActor {
  readonly type: 'customer' | 'staff' | 'system' | 'provider';
  readonly id?: string | null;
}

/** Which customer email (if any) a timeline move triggers. Unlisted moves send nothing. */
export function emailTemplateFor(
  kind: 'order' | 'payment' | 'delivery',
  from: string | null,
  to: string,
): string | null {
  if (kind === 'order') {
    if (from === null && to === 'pending_payment') return 'order_received';
    return to === 'cancelled' || to === 'expired' ? 'order_cancelled' : null;
  }
  if (kind === 'payment') {
    if (to === 'paid') return 'payment_confirmed';
    if (to === 'failed') return 'payment_failed';
    return to === 'refunded' || to === 'partially_refunded' ? 'order_refunded' : null;
  }
  if (to === 'out_for_delivery') return 'order_shipped';
  return to === 'delivered' ? 'order_delivered' : null;
}

/** Queues the email in the caller's transaction; the send job delivers it (S7.7). Idempotent. */
async function enqueueEmail(tx: Db, orderId: string, template: string, to: string, at: Date) {
  const [order] = await tx
    .select({ email: orders.contactEmail, locale: orders.locale })
    .from(orders)
    .where(eq(orders.id, orderId));
  if (!order?.email) return;
  // A refund may be partial and later full: each refund status mails once.
  const dedupeKey =
    template === 'order_refunded' ? `${template}:${orderId}:${to}` : `${template}:${orderId}`;
  await tx
    .insert(emailOutbox)
    .values({
      template,
      orderId,
      toEmail: order.email,
      locale: order.locale === 'en' ? 'en' : 'az',
      dedupeKey,
      nextAttemptAt: at,
    })
    .onConflictDoNothing({ target: emailOutbox.dedupeKey });
}

/** Appends one timeline row (and its queued email) in the caller's transaction. */
export async function recordStatusEvent(
  tx: Db,
  event: {
    orderId: string;
    kind: 'order' | 'payment' | 'delivery';
    from: string | null;
    to: string;
    actor: StatusActor;
    at: Date;
    reason?: string | undefined;
  },
): Promise<void> {
  await tx.insert(orderStatusEvents).values({
    orderId: event.orderId,
    kind: event.kind,
    fromStatus: event.from,
    toStatus: event.to,
    actorType: event.actor.type,
    actorId: event.actor.id ?? null,
    reason: event.reason ?? null,
    at: event.at,
  });
  const template = emailTemplateFor(event.kind, event.from, event.to);
  if (template) await enqueueEmail(tx, event.orderId, template, event.to, event.at);
  // Promotion usage follows the timeline: paid counts it, cancel/expiry frees the slot (both idempotent).
  if (event.kind === 'payment' && event.to === 'paid') {
    await countRedemption(tx, event.orderId, event.at);
  } else if (event.kind === 'order' && (event.to === 'cancelled' || event.to === 'expired')) {
    await releaseRedemption(tx, event.orderId, event.at);
  }
}

/** Moves a (row-locked) order and writes its event. Forbidden moves throw 409. */
export async function transitionOrder(
  tx: Db,
  order: { id: string; status: OrderStatus } & Partial<ReinstatementFacts>,
  to: OrderStatus,
  actor: StatusActor,
  now: Date,
  reason?: string,
): Promise<void> {
  const facts =
    order.paymentStatus === undefined
      ? undefined
      : { paymentStatus: order.paymentStatus, reviewReason: order.reviewReason ?? null };
  assertOrderTransition(order.status, to, facts);
  const moved = await tx
    .update(orders)
    .set({
      status: to,
      updatedAt: now,
      ...(to === 'expired' ? { expiredAt: now } : {}),
      ...(to === 'cancelled' ? { cancelledAt: now } : {}),
    })
    .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
    .returning({ id: orders.id });
  if (moved.length === 0) throw new AppError('conflict', 'The order changed. Try again.');
  await recordStatusEvent(tx, {
    orderId: order.id,
    kind: 'order',
    from: order.status,
    to,
    actor,
    at: now,
    reason,
  });
}
