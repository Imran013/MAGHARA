import 'server-only';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  inventoryItems,
  inventoryMovements,
  orderNotes,
  orders,
  payments,
  stockReservations,
} from '@/db/schema';
import {
  MANUAL_ORDER_TARGETS,
  type AdminOrderCancelBody,
  type AdminOrderNoteBody,
  type AdminOrderReinstateBody,
  type AdminOrderReviewResolveBody,
  type AdminOrderStatusResult,
  type AdminOrderTransitionBody,
  type OrderStatus,
  type PaymentStatus,
} from '@/contracts/orders';
import { writeAudit, type AuditRequestMeta } from '../audit';
import type { Db } from '../context';
import { assertPaymentTransition, recordStatusEvent, transitionOrder } from '../orders';
import { AppError } from '../shared';

interface StaffAction {
  readonly orderId: string;
  readonly staffId: string;
  readonly now: Date;
  readonly request: AuditRequestMeta;
}

async function lockOrder(tx: Db, orderId: string) {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
  if (!order) throw new AppError('not-found', 'Not found.');
  return order;
}

/** `orders.update`: a manual forward step (`processing`, `completed`), checked by the state machine. */
export async function transitionAdminOrder(
  db: Db,
  input: StaffAction & { body: AdminOrderTransitionBody },
): Promise<AdminOrderStatusResult> {
  const { orderId, staffId, now, body } = input;
  const actor = { type: 'staff', id: staffId } as const;
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    const from = order.status as OrderStatus;
    if (!(MANUAL_ORDER_TARGETS as readonly string[]).includes(body.to)) {
      throw new AppError('invalid-state-transition', 'This status change is not allowed.');
    }
    await transitionOrder(tx, { id: orderId, status: from }, body.to, actor, now, body.reason);
    await writeAudit(tx, {
      actor,
      permission: 'orders.update',
      action: 'order.transition',
      entityType: 'order',
      entityId: orderId,
      before: { status: from },
      after: { status: body.to },
      request: input.request,
    });
    return { orderId, status: body.to };
  });
}

/**
 * `orders.cancel`: cancels under the row lock, so a repeat is a no-op and stock goes back exactly
 * once. Held reservations are released; already sold stock is returned; in-flight payment attempts
 * are cancelled. A paid order is not refunded here (refunds are their own audited step).
 */
export async function cancelAdminOrder(
  db: Db,
  input: StaffAction & { body: AdminOrderCancelBody },
): Promise<AdminOrderStatusResult> {
  const { orderId, staffId, now, body } = input;
  const actor = { type: 'staff', id: staffId } as const;
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    const from = order.status as OrderStatus;
    if (from === 'cancelled') return { orderId, status: 'cancelled' };
    await transitionOrder(tx, { id: orderId, status: from }, 'cancelled', actor, now, body.reason);
    await tx.update(orders).set({ cancelReason: body.reason }).where(eq(orders.id, orderId));

    await tx
      .update(payments)
      .set({ status: 'cancelled', completedAt: now, updatedAt: now })
      .where(
        and(eq(payments.orderId, orderId), inArray(payments.status, ['initiated', 'pending'])),
      );
    const paymentStatus = order.paymentStatus as PaymentStatus;
    if (paymentStatus === 'initiated' || paymentStatus === 'pending') {
      assertPaymentTransition(paymentStatus, 'cancelled');
      await tx.update(orders).set({ paymentStatus: 'cancelled' }).where(eq(orders.id, orderId));
      await recordStatusEvent(tx, {
        orderId,
        kind: 'payment',
        from: paymentStatus,
        to: 'cancelled',
        actor,
        at: now,
      });
    }

    // Same item order as placement and expiry, so stock rows cannot deadlock.
    const held = await tx
      .select()
      .from(stockReservations)
      .where(
        and(
          eq(stockReservations.orderId, orderId),
          inArray(stockReservations.status, ['active', 'converted']),
        ),
      )
      .orderBy(asc(stockReservations.inventoryItemId));
    for (const r of held) {
      const sold = r.status === 'converted';
      const [after] = await tx
        .update(inventoryItems)
        .set({
          ...(sold
            ? { onHand: sql`${inventoryItems.onHand} + ${r.quantity}` }
            : { reserved: sql`${inventoryItems.reserved} - ${r.quantity}` }),
          version: sql`${inventoryItems.version} + 1`,
          updatedAt: now,
        })
        .where(eq(inventoryItems.id, r.inventoryItemId))
        .returning({ onHand: inventoryItems.onHand, reserved: inventoryItems.reserved });
      if (!sold) {
        await tx
          .update(stockReservations)
          .set({ status: 'released', resolvedAt: now })
          .where(eq(stockReservations.id, r.id));
      }
      await tx.insert(inventoryMovements).values({
        inventoryItemId: r.inventoryItemId,
        type: sold ? 'return' : 'release',
        deltaOnHand: sold ? r.quantity : 0,
        deltaReserved: sold ? 0 : -r.quantity,
        onHandAfter: after!.onHand,
        reservedAfter: after!.reserved,
        reservationId: r.id,
        orderId,
        staffUserId: staffId,
        reason: 'order cancelled',
        at: now,
      });
    }

    await writeAudit(tx, {
      actor,
      permission: 'orders.cancel',
      action: 'order.cancel',
      entityType: 'order',
      entityId: orderId,
      before: { status: from },
      after: { status: 'cancelled', reason: body.reason },
      request: input.request,
    });
    return { orderId, status: 'cancelled' };
  });
}

/** `orders.update`: appends an internal note. The audit row carries ids and length, never the text. */
export async function addAdminOrderNote(
  db: Db,
  input: StaffAction & { body: AdminOrderNoteBody },
): Promise<{ id: string }> {
  const { orderId, staffId, now, body } = input;
  const actor = { type: 'staff', id: staffId } as const;
  return db.transaction(async (tx) => {
    await lockOrder(tx, orderId);
    const [note] = await tx
      .insert(orderNotes)
      .values({ orderId, staffUserId: staffId, text: body.body, createdAt: now })
      .returning({ id: orderNotes.id });
    await writeAudit(tx, {
      actor,
      permission: 'orders.update',
      action: 'order.note',
      entityType: 'order',
      entityId: orderId,
      after: { noteId: note!.id, length: body.body.length },
      request: input.request,
    });
    return { id: note!.id };
  });
}

/**
 * `orders.update`: closes the open review flag and keeps the staff's note as an order note
 * (ADR-017). No open flag is `409`.
 */
export async function resolveAdminOrderReview(
  db: Db,
  input: StaffAction & { body: AdminOrderReviewResolveBody },
): Promise<{ orderId: string; resolved: true }> {
  const { orderId, staffId, now, body } = input;
  const actor = { type: 'staff', id: staffId } as const;
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (order.reviewRequiredAt === null || order.reviewResolvedAt !== null) {
      throw new AppError('conflict', 'There is no open review on this order.');
    }
    await tx.update(orders).set({ reviewResolvedAt: now }).where(eq(orders.id, orderId));
    const [note] = await tx
      .insert(orderNotes)
      .values({ orderId, staffUserId: staffId, text: body.note, createdAt: now })
      .returning({ id: orderNotes.id });
    await writeAudit(tx, {
      actor,
      permission: 'orders.update',
      action: 'order.review_resolve',
      entityType: 'order',
      entityId: orderId,
      before: { reviewReason: order.reviewReason, reviewOpen: true },
      after: { reviewOpen: false, noteId: note!.id },
      request: input.request,
    });
    return { orderId, resolved: true };
  });
}

/**
 * `orders.update`: late-payment reinstatement (ADR-017) `cancelled|expired -> confirmed`. Under the
 * order lock every held line is sold again from available stock; if any line cannot be covered
 * the whole step rolls back with `409`. A repeat on an order already reinstated is a no-op.
 */
export async function reinstateAdminOrder(
  db: Db,
  input: StaffAction & { body: AdminOrderReinstateBody },
): Promise<AdminOrderStatusResult> {
  const { orderId, staffId, now, body } = input;
  const actor = { type: 'staff', id: staffId } as const;
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    const from = order.status as OrderStatus;
    if (
      from === 'confirmed' &&
      order.reviewReason === 'late_payment' &&
      order.reviewResolvedAt !== null
    ) {
      return { orderId, status: 'confirmed' };
    }
    if (
      (from !== 'cancelled' && from !== 'expired') ||
      order.reviewReason !== 'late_payment' ||
      order.reviewResolvedAt !== null ||
      order.paymentStatus !== 'paid'
    ) {
      throw new AppError('invalid-state-transition', 'This status change is not allowed.');
    }

    // Same item order as placement, expiry and cancel, so stock rows cannot deadlock.
    const lines = await tx
      .select()
      .from(stockReservations)
      .where(
        and(
          eq(stockReservations.orderId, orderId),
          inArray(stockReservations.status, ['released', 'converted']),
        ),
      )
      .orderBy(asc(stockReservations.inventoryItemId));
    for (const r of lines) {
      const [after] = await tx
        .update(inventoryItems)
        .set({
          onHand: sql`${inventoryItems.onHand} - ${r.quantity}`,
          version: sql`${inventoryItems.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(inventoryItems.id, r.inventoryItemId),
            sql`${inventoryItems.onHand} - ${inventoryItems.reserved} >= ${r.quantity}`,
          ),
        )
        .returning({ onHand: inventoryItems.onHand, reserved: inventoryItems.reserved });
      if (!after) throw new AppError('conflict', 'Not enough stock to reinstate this order.');
      await tx
        .update(stockReservations)
        .set({ status: 'converted', resolvedAt: now })
        .where(eq(stockReservations.id, r.id));
      // The ledger shows the two steps: hold the units again, then sell them.
      const line = {
        inventoryItemId: r.inventoryItemId,
        reservationId: r.id,
        orderId,
        staffUserId: staffId,
        reason: 'order reinstated',
        at: now,
      };
      await tx.insert(inventoryMovements).values([
        {
          ...line,
          type: 'reservation',
          deltaOnHand: 0,
          deltaReserved: r.quantity,
          onHandAfter: after.onHand + r.quantity,
          reservedAfter: after.reserved + r.quantity,
        },
        {
          ...line,
          type: 'sale',
          deltaOnHand: -r.quantity,
          deltaReserved: -r.quantity,
          onHandAfter: after.onHand,
          reservedAfter: after.reserved,
        },
      ]);
    }

    await transitionOrder(
      tx,
      {
        id: orderId,
        status: from,
        paymentStatus: order.paymentStatus as PaymentStatus,
        reviewReason: order.reviewReason,
      },
      'confirmed',
      actor,
      now,
      body.reason,
    );
    await tx
      .update(orders)
      .set({ paidAt: order.paidAt ?? now, reviewResolvedAt: now })
      .where(eq(orders.id, orderId));
    await writeAudit(tx, {
      actor,
      permission: 'orders.update',
      action: 'order.reinstate',
      entityType: 'order',
      entityId: orderId,
      before: { status: from },
      after: { status: 'confirmed', reason: body.reason ?? null },
      request: input.request,
    });
    return { orderId, status: 'confirmed' };
  });
}
