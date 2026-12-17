import 'server-only';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { orderNotes, orderStatusEvents, orders, payments, staffUsers } from '@/db/schema';
import {
  type AdminOrderDetailView,
  type AdminOrderListItem,
  type AdminOrderListQuery,
  type OrderStatus,
  type PaymentStatus,
  type DeliveryProgressStatus,
} from '@/contracts/orders';
import { DEFAULT_ADMIN_PAGE, type Page } from '@/contracts/staff-admin';
import { azn } from '../catalog-public';
import type { Db } from '../context';
import { allowedDeliveryNext, orderDetail } from '../orders';
import { AppError, escapeLike, signCursor, verifyCursor } from '../shared';

const openReview = sql`(${orders.reviewRequiredAt} IS NOT NULL AND ${orders.reviewResolvedAt} IS NULL)`;

/** Staff list, newest first, keyset `(placed_at, id)` descending. A cursor fits only its filters. */
export async function listAdminOrders(
  db: Db,
  cursorKey: Uint8Array,
  query: AdminOrderListQuery,
): Promise<Page<AdminOrderListItem>> {
  const limit = query.limit ?? DEFAULT_ADMIN_PAGE;
  const filters = [
    query.status,
    query.payment,
    query.delivery,
    query.from,
    query.to,
    query.orderNumber,
    query.customer,
    query.review,
  ];
  const scope = `admin-orders:${filters.map((f) => f ?? '').join('|')}`;
  let after;
  if (query.cursor !== undefined) {
    const v = verifyCursor(cursorKey, scope, query.cursor);
    const [ts, id] = v ?? [];
    if (ts === undefined || id === undefined || v?.length !== 2) {
      throw new AppError('validation', 'Request validation failed.', [
        { pointer: '/query/cursor', code: 'invalid_cursor', message: 'Kursor düzgün deyil.' },
      ]);
    }
    after = sql`(${orders.placedAt}, ${orders.id}) < (${ts}::timestamptz, ${id}::uuid)`;
  }
  const like = query.customer === undefined ? undefined : `%${escapeLike(query.customer)}%`;
  const where = and(
    query.status ? eq(orders.status, query.status) : undefined,
    query.payment ? eq(orders.paymentStatus, query.payment) : undefined,
    query.delivery ? eq(orders.deliveryStatus, query.delivery) : undefined,
    query.from ? sql`${orders.placedAt} >= ${query.from}::date` : undefined,
    query.to ? sql`${orders.placedAt} < (${query.to}::date + 1)` : undefined,
    query.orderNumber === undefined
      ? undefined
      : ilike(orders.number, `${escapeLike(query.orderNumber)}%`),
    like === undefined
      ? undefined
      : or(
          ilike(orders.contactName, like),
          ilike(orders.contactEmail, like),
          ilike(orders.contactPhone, like),
        ),
    query.review ? openReview : undefined,
    after,
  );
  const rows = await db
    .select({
      order: orders,
      atText: sql<string>`${orders.placedAt}::text`,
      reviewOpen: sql<boolean>`${openReview}`,
    })
    .from(orders)
    .where(where)
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map(({ order: o, reviewOpen }) => ({
      id: o.id,
      orderNumber: o.number,
      status: o.status as OrderStatus,
      paymentStatus: o.paymentStatus as PaymentStatus,
      deliveryStatus: o.deliveryStatus as DeliveryProgressStatus,
      total: azn(o.totalMinor),
      placedAt: o.placedAt.toISOString(),
      customerName: o.contactName,
      reviewOpen,
    })),
    nextCursor:
      rows.length > limit && last
        ? signCursor(cursorKey, scope, [last.atText, last.order.id])
        : null,
  };
}

/**
 * Full staff view: the buyer view unmasked plus payments, review state and the whole timeline with
 * actors (including events hidden from the customer).
 */
export async function getAdminOrder(db: Db, orderId: string): Promise<AdminOrderDetailView> {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order) throw new AppError('not-found', 'Not found.');
  // The buyer's `masked` flag and filtered timeline are replaced by the staff timeline below.
  const { masked, timeline, ...base } = await orderDetail(db, order, false);
  void masked;
  void timeline;
  const [events, pays, notes] = await Promise.all([
    db
      .select()
      .from(orderStatusEvents)
      .where(eq(orderStatusEvents.orderId, orderId))
      .orderBy(asc(orderStatusEvents.at), asc(orderStatusEvents.id)),
    db
      .select()
      .from(payments)
      .where(eq(payments.orderId, orderId))
      .orderBy(asc(payments.initiatedAt), asc(payments.id)),
    db
      .select({ note: orderNotes, authorName: staffUsers.fullName })
      .from(orderNotes)
      .innerJoin(staffUsers, eq(staffUsers.id, orderNotes.staffUserId))
      .where(eq(orderNotes.orderId, orderId))
      .orderBy(desc(orderNotes.createdAt), desc(orderNotes.id)),
  ]);
  return {
    ...base,
    id: order.id,
    version: order.version,
    cancelReason: order.cancelReason,
    requiresAgeCheck: order.requiresAgeCheck,
    allowedNext: base.delivery
      ? allowedDeliveryNext(base.delivery.status, {
          type: base.delivery.type,
          status: order.status as OrderStatus,
        })
      : [],
    review:
      order.reviewReason === null
        ? null
        : { reason: order.reviewReason, resolved: order.reviewResolvedAt !== null },
    payments: pays.map((p) => ({
      id: p.id,
      method: p.method,
      status: p.status as PaymentStatus,
      amount: azn(p.amountMinor),
      refunded: azn(p.refundedMinor),
      initiatedAt: p.initiatedAt.toISOString(),
    })),
    notes: notes.map(({ note, authorName }) => ({
      id: note.id,
      body: note.text,
      authorId: note.staffUserId,
      authorName,
      createdAt: note.createdAt.toISOString(),
    })),
    timeline: events.map((e) => ({
      kind: e.kind as 'order' | 'payment' | 'delivery',
      from: e.fromStatus,
      status: e.toStatus,
      at: e.at.toISOString(),
      actorType: e.actorType as 'customer' | 'staff' | 'system' | 'provider',
      actorId: e.actorId,
      reason: e.reason,
      customerVisible: e.customerVisible,
    })),
  };
}
