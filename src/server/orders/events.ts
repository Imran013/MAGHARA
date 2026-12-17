import 'server-only';
import { and, eq } from 'drizzle-orm';
import { orderStatusEvents, orders } from '@/db/schema';
import type { OrderStatus } from '@/contracts/orders';
import type { Db } from '../context';
import { AppError } from '../shared';
import { assertOrderTransition, type ReinstatementFacts } from './state-machine';

export interface StatusActor {
  readonly type: 'customer' | 'staff' | 'system' | 'provider';
  readonly id?: string | null;
}

/** Appends one timeline row in the caller's transaction. */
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
