import 'server-only';
import { and, asc, count, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import {
  inventoryItems,
  inventoryMovements,
  orders,
  payments,
  stockReservations,
} from '@/db/schema';
import type { PaymentStatus } from '@/contracts/orders';
import type { Db } from '../context';
import { recordStatusEvent, transitionOrder } from './events';
import { assertPaymentTransition } from './state-machine';

const BATCH = 100;
const ALERT_PER_HOUR = 20;
const SYSTEM = { type: 'system' } as const;

/**
 * One order in one transaction: the status is checked under the row lock, so a second run (or a
 * payment that confirmed it meanwhile) changes nothing and stock is released exactly once.
 */
async function expireOne(db: Db, orderId: string, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select({ status: orders.status, paymentStatus: orders.paymentStatus })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for('update');
    if (order?.status !== 'pending_payment') return false;
    await transitionOrder(tx, { id: orderId, status: order.status }, 'expired', SYSTEM, now);

    await tx
      .update(payments)
      .set({ status: 'expired', completedAt: now, updatedAt: now })
      .where(
        and(eq(payments.orderId, orderId), inArray(payments.status, ['initiated', 'pending'])),
      );

    const paymentStatus = order.paymentStatus as PaymentStatus;
    if (paymentStatus === 'initiated' || paymentStatus === 'pending') {
      assertPaymentTransition(paymentStatus, 'expired');
      await tx.update(orders).set({ paymentStatus: 'expired' }).where(eq(orders.id, orderId));
      await recordStatusEvent(tx, {
        orderId,
        kind: 'payment',
        from: paymentStatus,
        to: 'expired',
        actor: SYSTEM,
        at: now,
      });
    }

    // Item order matches placement, so the two can never deadlock on stock rows.
    const held = await tx
      .select()
      .from(stockReservations)
      .where(and(eq(stockReservations.orderId, orderId), eq(stockReservations.status, 'active')))
      .orderBy(asc(stockReservations.inventoryItemId));
    for (const r of held) {
      const [after] = await tx
        .update(inventoryItems)
        .set({
          reserved: sql`${inventoryItems.reserved} - ${r.quantity}`,
          version: sql`${inventoryItems.version} + 1`,
          updatedAt: now,
        })
        .where(eq(inventoryItems.id, r.inventoryItemId))
        .returning({ onHand: inventoryItems.onHand, reserved: inventoryItems.reserved });
      await tx
        .update(stockReservations)
        .set({ status: 'released', resolvedAt: now })
        .where(eq(stockReservations.id, r.id));
      await tx.insert(inventoryMovements).values({
        inventoryItemId: r.inventoryItemId,
        type: 'release',
        deltaOnHand: 0,
        deltaReserved: -r.quantity,
        onHandAfter: after!.onHand,
        reservedAfter: after!.reserved,
        reservationId: r.id,
        orderId,
        at: now,
      });
    }
    return true;
  });
}

/**
 * Releases reservations past their TTL and marks the orders `expired` (S5.4). A failing order is
 * logged and left for the next run; it never blocks the others. Returns how many expired.
 */
export async function expireOrders(
  db: Db,
  now: Date,
  logger: Logger,
  /** ADR-017: asks the provider once; a confirmed order is then left alone. */
  beforeExpire?: (orderId: string) => Promise<void>,
): Promise<number> {
  const due = await db
    .selectDistinct({ id: orders.id })
    .from(stockReservations)
    .innerJoin(orders, eq(orders.id, stockReservations.orderId))
    .where(
      and(
        eq(stockReservations.status, 'active'),
        lte(stockReservations.expiresAt, now),
        eq(orders.status, 'pending_payment'),
      ),
    )
    .limit(BATCH);
  let expired = 0;
  for (const { id } of due) {
    try {
      await beforeExpire?.(id);
    } catch (error) {
      logger.error({ err: error, event: 'orders.status_query_failed', orderId: id }, 'not queried');
    }
    try {
      if (await expireOne(db, id, now)) expired += 1;
    } catch (error) {
      logger.error({ err: error, event: 'orders.expiry_failed', orderId: id }, 'expiry failed');
    }
  }
  if (expired > 0) {
    // SEC-65: many expiries in an hour point to stock hoarding.
    const [recent] = await db
      .select({ n: count() })
      .from(orders)
      .where(gt(orders.expiredAt, new Date(now.getTime() - 60 * 60 * 1000)));
    if ((recent?.n ?? 0) > ALERT_PER_HOUR) {
      logger.warn(
        { event: 'security.order_expiry_spike', count: recent?.n },
        'many expired orders',
      );
    }
  }
  return expired;
}
