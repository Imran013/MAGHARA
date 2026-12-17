import 'server-only';
import { and, asc, eq, sql } from 'drizzle-orm';
import { carts, inventoryItems, inventoryMovements, orders, stockReservations } from '@/db/schema';
import type { Db } from '../context';
import { transitionOrder, type StatusActor } from './events';

/**
 * Payment confirmed for a row-locked `pending_payment` order (overview.md 5): the order is
 * confirmed, its reservations become a sale and the cart it came from is converted.
 */
export async function confirmPaidOrder(
  tx: Db,
  order: { id: string; cartId: string | null },
  actor: StatusActor,
  now: Date,
): Promise<void> {
  await transitionOrder(tx, { id: order.id, status: 'pending_payment' }, 'confirmed', actor, now);
  await tx.update(orders).set({ paidAt: now }).where(eq(orders.id, order.id));

  // Item order matches placement and expiry, so stock rows never deadlock.
  const held = await tx
    .select()
    .from(stockReservations)
    .where(and(eq(stockReservations.orderId, order.id), eq(stockReservations.status, 'active')))
    .orderBy(asc(stockReservations.inventoryItemId));
  for (const r of held) {
    const [after] = await tx
      .update(inventoryItems)
      .set({
        onHand: sql`${inventoryItems.onHand} - ${r.quantity}`,
        reserved: sql`${inventoryItems.reserved} - ${r.quantity}`,
        version: sql`${inventoryItems.version} + 1`,
        updatedAt: now,
      })
      .where(eq(inventoryItems.id, r.inventoryItemId))
      .returning({ onHand: inventoryItems.onHand, reserved: inventoryItems.reserved });
    await tx
      .update(stockReservations)
      .set({ status: 'converted', resolvedAt: now })
      .where(eq(stockReservations.id, r.id));
    await tx.insert(inventoryMovements).values({
      inventoryItemId: r.inventoryItemId,
      type: 'sale',
      deltaOnHand: -r.quantity,
      deltaReserved: -r.quantity,
      onHandAfter: after!.onHand,
      reservedAfter: after!.reserved,
      reservationId: r.id,
      orderId: order.id,
      at: now,
    });
  }
  if (order.cartId !== null) {
    await tx
      .update(carts)
      .set({ status: 'converted', convertedOrderId: order.id, couponId: null, updatedAt: now })
      .where(and(eq(carts.id, order.cartId), eq(carts.status, 'active')));
  }
}
