import 'server-only';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  orderAddresses,
  orderLineChildren,
  orderLines,
  orderStatusEvents,
  orders,
  shipments,
} from '@/db/schema';
import {
  DEFAULT_ORDER_PAGE,
  type DeliveryProgressStatus,
  type OrderDetailView,
  type OrderListQuery,
  type OrderLookupBody,
  type OrderStatus,
  type OrderSummaryView,
  type PaymentStatus,
} from '@/contracts/orders';
import { azn } from '../catalog-public';
import type { Db } from '../context';
import { AppError, normalizeEmail, signCursor, verifyCursor } from '../shared';

type OrderRow = typeof orders.$inferSelect;

const notFound = () => new AppError('not-found', 'Not found.');

function summary(order: OrderRow): OrderSummaryView {
  return {
    orderNumber: order.number,
    status: order.status as OrderStatus,
    paymentStatus: order.paymentStatus as PaymentStatus,
    deliveryStatus: order.deliveryStatus as DeliveryProgressStatus,
    total: azn(order.totalMinor),
    placedAt: order.placedAt.toISOString(),
  };
}

/** The signed-in customer's orders, newest first, keyset `(placed_at, id)` descending. */
export async function listCustomerOrders(
  db: Db,
  cursorKey: Uint8Array,
  customerId: string,
  query: OrderListQuery,
): Promise<{ items: OrderSummaryView[]; nextCursor: string | null }> {
  const limit = query.limit ?? DEFAULT_ORDER_PAGE;
  const scope = `account-orders:${customerId}`;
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
  const rows = await db
    // Full microsecond precision for the cursor; a `Date` would drop it.
    .select({ order: orders, atText: sql<string>`${orders.placedAt}::text` })
    .from(orders)
    .where(and(eq(orders.customerId, customerId), after))
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => summary(r.order)),
    nextCursor:
      rows.length > limit && last
        ? signCursor(cursorKey, scope, [last.atText, last.order.id])
        : null,
  };
}

export async function findCustomerOrder(db: Db, customerId: string, orderNumber: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.number, orderNumber), eq(orders.customerId, customerId)));
  if (!order) throw notFound();
  return order;
}

/** Unknown number, wrong contact and anonymised order are the same 404. */
export async function findOrderByContact(db: Db, input: OrderLookupBody) {
  const [order] = await db.select().from(orders).where(eq(orders.number, input.orderNumber));
  const matches =
    input.email !== undefined
      ? !!order?.contactEmail && normalizeEmail(order.contactEmail) === normalizeEmail(input.email)
      : !!order?.contactPhone && order.contactPhone === input.phone;
  if (!order || !matches) throw notFound();
  return order;
}

const hidden = '***';
const maskName = (v: string | null) => (v === null ? null : `${[...v][0] ?? ''}${hidden}`);

/**
 * Builds the buyer view from the order snapshots, field by field so staff and internal columns
 * cannot leak. The caller has already proven access; `masked` is for lookup tokens.
 */
export async function orderDetail(
  db: Db,
  order: OrderRow,
  masked: boolean,
): Promise<OrderDetailView> {
  const lines = await db
    .select()
    .from(orderLines)
    .where(eq(orderLines.orderId, order.id))
    .orderBy(asc(orderLines.position), asc(orderLines.id));
  const lineIds = lines.map((l) => l.id);
  const children = lineIds.length
    ? await db
        .select()
        .from(orderLineChildren)
        .where(inArray(orderLineChildren.orderLineId, lineIds))
        .orderBy(asc(orderLineChildren.id))
    : [];
  const [address] = await db
    .select()
    .from(orderAddresses)
    .where(eq(orderAddresses.orderId, order.id));
  const [shipment] = await db.select().from(shipments).where(eq(shipments.orderId, order.id));
  const events = await db
    .select({
      kind: orderStatusEvents.kind,
      status: orderStatusEvents.toStatus,
      at: orderStatusEvents.at,
    })
    .from(orderStatusEvents)
    .where(
      and(eq(orderStatusEvents.orderId, order.id), eq(orderStatusEvents.customerVisible, true)),
    )
    .orderBy(asc(orderStatusEvents.at), asc(orderStatusEvents.id));

  return {
    ...summary(order),
    masked,
    totals: {
      subtotal: azn(order.subtotalMinor),
      discount: azn(order.discountMinor),
      delivery: azn(order.deliveryMinor),
      tax: azn(order.taxMinor),
      total: azn(order.totalMinor),
    },
    lines: lines.map((l) => ({
      type: l.type as OrderDetailView['lines'][number]['type'],
      name: l.nameSnapshot,
      sku: l.skuSnapshot,
      unitPrice: azn(l.unitPriceMinor),
      quantity: l.quantity,
      lineTotal: azn(l.unitPriceMinor * l.quantity - l.lineDiscountMinor),
      giftMessage: masked ? null : l.giftMessage,
      children: children
        .filter((c) => c.orderLineId === l.id)
        .map((c) => ({ name: c.nameSnapshot, sku: c.skuSnapshot, quantity: c.quantity })),
    })),
    delivery: shipment
      ? {
          type: shipment.type as 'courier' | 'pickup',
          method: shipment.methodName,
          pickupPoint:
            shipment.pickupPointName === null
              ? null
              : { name: shipment.pickupPointName, address: shipment.pickupPointAddress },
          status: shipment.status as DeliveryProgressStatus,
          trackingNote: shipment.trackingNote,
          preparingAt: shipment.preparingAt?.toISOString() ?? null,
          outForDeliveryAt: shipment.outForDeliveryAt?.toISOString() ?? null,
          readyAt: shipment.readyAt?.toISOString() ?? null,
          deliveredAt: shipment.deliveredAt?.toISOString() ?? null,
        }
      : null,
    contact: {
      name: masked ? maskName(order.contactName) : order.contactName,
      email: masked ? null : order.contactEmail,
      phone: masked ? null : order.contactPhone,
    },
    address: address
      ? {
          recipientName: masked ? maskName(address.recipientName) : address.recipientName,
          phone: masked ? null : address.phone,
          city: address.city,
          district: masked ? null : address.district,
          streetLine: masked ? null : address.streetLine,
          building: masked ? null : address.building,
          apartment: masked ? null : address.apartment,
          notes: masked ? null : address.notes,
        }
      : null,
    timeline: events.map((e) => ({
      kind: e.kind as OrderDetailView['timeline'][number]['kind'],
      status: e.status,
      at: e.at.toISOString(),
    })),
  };
}
