import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auditLog,
  inventoryItems,
  inventoryMovements,
  orderNotes,
  orderStatusEvents,
  orders,
  shipments,
} from '@/db/schema';
import type { AdminOrderDetailView, AdminOrderListItem } from '@/contracts/orders';
import { confirmPaidOrder, orderDetail } from '@/server/orders';
import { adminRequest, signedIn, withId } from '../../helpers/staff';
import { makeItem } from '../cart/helpers';
import {
  cartWith,
  clearRateLimits,
  createCheckoutEnv,
  orderBody,
  orderByNumber,
  placeOrder,
  stockOf,
  type CheckoutEnv,
} from '../checkout/helpers';

let env: CheckoutEnv;
let item: Awaited<ReturnType<typeof makeItem>>;
let reader: { id: string; cookie: string };
let updater: { id: string; cookie: string };
let canceller: { id: string; cookie: string };

type Page = { items: AdminOrderListItem[]; nextCursor: string | null };
const db = () => env.c.env.handle.db;
const routes = () => env.c.env.orders;
const total = () => item.priceMinor + 700;
const place = async () => {
  await clearRateLimits(env);
  const res = await placeOrder(env, orderBody(env, total()), await cartWith(env, item.variantId));
  expect(res.status).toBe(201);
  return orderByNumber(env, ((await res.json()) as { orderNumber: string }).orderNumber);
};
const get = (id: string, cookie = reader.cookie) =>
  routes().get(adminRequest(`/api/v1/admin/orders/${id}`, { cookie }), withId(id) as never);
const list = (query: string, cookie = reader.cookie) =>
  routes().list(adminRequest(`/api/v1/admin/orders${query}`, { cookie }));
const PATHS = {
  transition: 'transitions',
  cancel: 'cancel',
  note: 'notes',
  reinstate: 'reinstate',
  reviewResolve: 'review/resolve',
} as const;
const post = (name: keyof typeof PATHS, id: string, body: unknown, cookie: string) =>
  routes()[name](
    adminRequest(`/api/v1/admin/orders/${id}/${PATHS[name]}`, {
      cookie,
      body,
    }),
    withId(id) as never,
  );
const auditFor = async (action: string, id: string) =>
  (await db().select().from(auditLog)).filter((a) => a.action === action && a.entityId === id);

beforeAll(async () => {
  env = await createCheckoutEnv();
  item = await makeItem(env);
  reader = await signedIn(env.c.env, 'Order reader', ['orders.read']);
  updater = await signedIn(env.c.env, 'Order updater', ['orders.update']);
  canceller = await signedIn(env.c.env, 'Order canceller', ['orders.cancel']);
});
afterAll(async () => {
  await env.close();
});
beforeEach(() => clearRateLimits(env));

describe('admin orders read (S7.4)', () => {
  it('lists with filters and cursor pagination, and rejects a foreign cursor', async () => {
    const a = await place();
    const b = await place();
    await db().update(orders).set({ status: 'confirmed' }).where(eq(orders.id, a.id));
    const first = (await (await list('?limit=1')).json()) as Page;
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    const next = (await (await list(`?limit=50&cursor=${first.nextCursor}`)).json()) as Page;
    expect(next.items.map((i) => i.id)).not.toContain(first.items[0]!.id);

    // The cursor belongs to the unfiltered list.
    expect((await list(`?status=confirmed&cursor=${first.nextCursor}`)).status).toBe(422);

    const confirmed = (await (await list('?status=confirmed')).json()) as Page;
    expect(confirmed.items.map((i) => i.id)).toEqual([a.id]);
    const byNumber = (await (await list(`?orderNumber=${b.number}`)).json()) as Page;
    expect(byNumber.items.map((i) => i.id)).toEqual([b.id]);
    const none = (await (await list('?from=2999-01-01')).json()) as Page;
    expect(none.items).toEqual([]);
    expect((await list('?from=2030-02-01&to=2030-01-01')).status).toBe(422);
    expect((await list('?status=nope')).status).toBe(422);
  });

  it('shows lines, payments and a timeline with actors; unknown id is 404', async () => {
    const o = await place();
    const view = (await (await get(o.id)).json()) as AdminOrderDetailView;
    expect(view.orderNumber).toBe(o.number);
    expect(view.lines.length).toBeGreaterThan(0);
    expect(view.payments.length).toBeGreaterThan(0);
    expect(view.timeline[0]).toMatchObject({ actorType: expect.any(String) });
    expect(view.contact.email).not.toBeNull();
    expect((await get(crypto.randomUUID())).status).toBe(404);
  });
});

describe('admin order actions (S7.4)', () => {
  it('moves processing then completed, and refuses everything else with 409', async () => {
    const o = await place();
    expect((await post('transition', o.id, { to: 'processing' }, updater.cookie)).status).toBe(409);
    await db().update(orders).set({ status: 'confirmed' }).where(eq(orders.id, o.id));
    for (const to of ['completed', 'confirmed', 'expired', 'cancelled', 'pending_payment']) {
      expect((await post('transition', o.id, { to }, updater.cookie)).status, to).toBe(409);
    }
    const ok = await post(
      'transition',
      o.id,
      { to: 'processing', reason: 'packed' },
      updater.cookie,
    );
    expect(ok.status).toBe(200);
    expect((await post('transition', o.id, { to: 'completed' }, updater.cookie)).status).toBe(200);
    expect((await orderByNumber(env, o.number)).status).toBe('completed');
    const events = await db()
      .select()
      .from(orderStatusEvents)
      .where(eq(orderStatusEvents.orderId, o.id));
    expect(events.find((e) => e.toStatus === 'processing')).toMatchObject({
      actorType: 'staff',
      actorId: updater.id,
      reason: 'packed',
    });
    expect(await auditFor('order.transition', o.id)).toHaveLength(2);
    expect((await post('transition', o.id, { to: 'bogus' }, updater.cookie)).status).toBe(422);
  });

  it('cancels a pending order, releases stock once and audits; a repeat is a no-op', async () => {
    const before = await stockOf(env, item.itemId);
    const o = await place();
    expect((await stockOf(env, item.itemId)).reserved).toBe(before.reserved + 1);
    const res = await post('cancel', o.id, { reason: 'customer asked' }, canceller.cookie);
    expect(res.status).toBe(200);
    expect(await stockOf(env, item.itemId)).toEqual(before);
    const row = await orderByNumber(env, o.number);
    expect(row).toMatchObject({ status: 'cancelled', cancelReason: 'customer asked' });
    expect(row.paymentStatus).toBe('cancelled');

    const again = await post('cancel', o.id, { reason: 'customer asked' }, canceller.cookie);
    expect(again.status).toBe(200);
    expect(await stockOf(env, item.itemId)).toEqual(before);
    const releases = (await db().select().from(inventoryMovements)).filter(
      (m) => m.orderId === o.id && m.type === 'release',
    );
    expect(releases).toHaveLength(1);
    expect(await auditFor('order.cancel', o.id)).toHaveLength(1);
  });

  it('returns sold stock when a confirmed order is cancelled; completed cannot be cancelled', async () => {
    const o = await place();
    const actor = { type: 'system' } as const;
    await db().transaction((tx) => confirmPaidOrder(tx, o, actor, env.c.env.clock.now));
    const sold = await stockOf(env, item.itemId);
    const res = await post('cancel', o.id, { reason: 'out of stock' }, canceller.cookie);
    expect(res.status).toBe(200);
    const after = await stockOf(env, item.itemId);
    expect(after.onHand).toBe(sold.onHand + 1);
    expect(after.reserved).toBe(sold.reserved);

    const done = await place();
    for (const status of ['confirmed', 'processing', 'completed']) {
      await db().update(orders).set({ status }).where(eq(orders.id, done.id));
    }
    const late = await post('cancel', done.id, { reason: 'too late' }, canceller.cookie);
    expect(late.status).toBe(409);
  });

  it('validates the cancel body and returns 404 for an unknown order', async () => {
    const o = await place();
    expect((await post('cancel', o.id, {}, canceller.cookie)).status).toBe(422);
    const extra = await post(
      'cancel',
      o.id,
      { reason: 'valid reason', extra: 1 },
      canceller.cookie,
    );
    expect(extra.status).toBe(422);
    const unknown = await post(
      'cancel',
      crypto.randomUUID(),
      { reason: 'whatever' },
      canceller.cookie,
    );
    expect(unknown.status).toBe(404);
    expect((await orderByNumber(env, o.number)).status).toBe('pending_payment');
  });
});

describe('admin order permissions', () => {
  it('denies each endpoint without its permission and does not write', async () => {
    const o = await place();
    const want = (cookie: string) => (cookie === '' ? 401 : 403);
    for (const cookie of [updater.cookie, canceller.cookie, '']) {
      expect((await get(o.id, cookie)).status).toBe(want(cookie));
      expect((await list('', cookie)).status).toBe(want(cookie));
    }
    for (const cookie of [reader.cookie, canceller.cookie, '']) {
      const res = await post('transition', o.id, { to: 'processing' }, cookie);
      expect(res.status).toBe(want(cookie));
    }
    for (const cookie of [reader.cookie, updater.cookie, '']) {
      const res = await post('cancel', o.id, { reason: 'no permission' }, cookie);
      expect(res.status).toBe(want(cookie));
    }
    expect((await orderByNumber(env, o.number)).status).toBe('pending_payment');
  });
});

const SECRET = 'internal-only-remark-7731';
const flagLate = (id: string) =>
  db()
    .update(orders)
    .set({ paymentStatus: 'paid', reviewRequiredAt: new Date(), reviewReason: 'late_payment' })
    .where(eq(orders.id, id));
const denied = (cookie: string) => (cookie === '' ? 401 : 403);

describe('admin order notes (S7.4)', () => {
  it('adds a note, lists it newest first with author, audits without the text', async () => {
    const o = await place();
    const first = await post('note', o.id, { body: '  first  ' }, updater.cookie);
    expect(first.status).toBe(201);
    await post('note', o.id, { body: SECRET }, updater.cookie);
    const view = (await (await get(o.id)).json()) as AdminOrderDetailView;
    expect(view.notes.map((n) => n.body)).toEqual([SECRET, 'first']);
    expect(view.notes[0]).toMatchObject({ authorId: updater.id, authorName: 'Test Staff' });
    const audits = await auditFor('order.note', o.id);
    expect(audits).toHaveLength(2);
    expect(JSON.stringify(audits)).not.toContain(SECRET);
  });

  it('validates, 404s, and enforces permission', async () => {
    const o = await place();
    const bad = [{}, { body: '   ' }, { body: 'x'.repeat(2001) }, { body: 'ok', extra: 1 }];
    for (const body of bad) {
      expect((await post('note', o.id, body, updater.cookie)).status).toBe(422);
    }
    const unknown = await post('note', crypto.randomUUID(), { body: 'hi' }, updater.cookie);
    expect(unknown.status).toBe(404);
    for (const cookie of [reader.cookie, canceller.cookie, '']) {
      const res = await post('note', o.id, { body: 'hi' }, cookie);
      expect(res.status).toBe(denied(cookie));
    }
    expect(await db().select().from(orderNotes).where(eq(orderNotes.orderId, o.id))).toEqual([]);
  });

  it('never appears in the customer or guest order view', async () => {
    const o = await place();
    await post('note', o.id, { body: SECRET }, updater.cookie);
    const row = await orderByNumber(env, o.number);
    for (const masked of [true, false]) {
      const view = await orderDetail(db(), row, masked);
      expect(JSON.stringify(view)).not.toContain(SECRET);
      expect(view).not.toHaveProperty('notes');
    }
  });
});

describe('admin order reinstate (S7.4, ADR-017)', () => {
  const cancelled = async () => {
    const o = await place();
    await post('cancel', o.id, { reason: 'customer asked' }, canceller.cookie);
    await flagLate(o.id);
    return o;
  };

  it('re-reserves stock, confirms, resolves the review and is idempotent', async () => {
    const before = await stockOf(env, item.itemId);
    const o = await cancelled();
    const res = await post('reinstate', o.id, { reason: 'paid late' }, updater.cookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ orderId: o.id, status: 'confirmed' });
    const after = await stockOf(env, item.itemId);
    expect(after.onHand).toBe(before.onHand - 1);
    expect(after.reserved).toBe(before.reserved);
    const row = await orderByNumber(env, o.number);
    expect(row.status).toBe('confirmed');
    expect(row.reviewResolvedAt).not.toBeNull();
    expect(row.paidAt).not.toBeNull();
    const events = await db()
      .select()
      .from(orderStatusEvents)
      .where(eq(orderStatusEvents.orderId, o.id));
    const event = events.find((e) => e.toStatus === 'confirmed' && e.actorType === 'staff');
    expect(event).toMatchObject({ actorId: updater.id, reason: 'paid late' });

    expect((await post('reinstate', o.id, {}, updater.cookie)).status).toBe(200);
    expect(await stockOf(env, item.itemId)).toEqual(after);
    const sales = (await db().select().from(inventoryMovements)).filter(
      (m) => m.orderId === o.id && m.type === 'sale',
    );
    expect(sales).toHaveLength(1);
    expect(await auditFor('order.reinstate', o.id)).toHaveLength(1);
  });

  it('returns 409 and changes nothing when stock cannot be re-reserved', async () => {
    const o = await cancelled();
    const snap = await stockOf(env, item.itemId);
    const setOnHand = (onHand: number) =>
      db().update(inventoryItems).set({ onHand }).where(eq(inventoryItems.id, item.itemId));
    await setOnHand(snap.reserved);
    const res = await post('reinstate', o.id, {}, updater.cookie);
    expect(res.status).toBe(409);
    expect((await orderByNumber(env, o.number)).status).toBe('cancelled');
    expect((await stockOf(env, item.itemId)).onHand).toBe(snap.reserved);
    expect(await auditFor('order.reinstate', o.id)).toHaveLength(0);
    await setOnHand(snap.onHand);
  });

  it('refuses wrong states with 409, unknown ids with 404, bad bodies with 422', async () => {
    const pending = await place();
    expect((await post('reinstate', pending.id, {}, updater.cookie)).status).toBe(409);
    const noFlag = await place();
    await post('cancel', noFlag.id, { reason: 'customer asked' }, canceller.cookie);
    expect((await post('reinstate', noFlag.id, {}, updater.cookie)).status).toBe(409);
    expect((await post('reinstate', crypto.randomUUID(), {}, updater.cookie)).status).toBe(404);
    expect((await post('reinstate', pending.id, { reason: 'x' }, updater.cookie)).status).toBe(422);
    for (const cookie of [reader.cookie, canceller.cookie, '']) {
      const res = await post('reinstate', pending.id, {}, cookie);
      expect(res.status).toBe(denied(cookie));
    }
  });
});

describe('admin order review resolve (S7.4, ADR-017)', () => {
  it('clears the open flag, stores the note and audits without the text', async () => {
    const o = await place();
    await db()
      .update(orders)
      .set({ reviewRequiredAt: new Date(), reviewReason: 'duplicate_payment' })
      .where(eq(orders.id, o.id));
    const open = (await (await list('?review=open')).json()) as Page;
    expect(open.items.map((i) => i.id)).toContain(o.id);

    const res = await post('reviewResolve', o.id, { note: SECRET }, updater.cookie);
    expect(res.status).toBe(200);
    const view = (await (await get(o.id)).json()) as AdminOrderDetailView;
    expect(view.review).toMatchObject({ reason: 'duplicate_payment', resolved: true });
    expect(view.notes.map((n) => n.body)).toEqual([SECRET]);
    const audits = await auditFor('order.review_resolve', o.id);
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toContain(SECRET);
    const after = (await (await list('?review=open')).json()) as Page;
    expect(after.items.map((i) => i.id)).not.toContain(o.id);

    expect((await post('reviewResolve', o.id, { note: 'again' }, updater.cookie)).status).toBe(409);
  });

  it('requires a note, an open flag, an existing order and the permission', async () => {
    const o = await place();
    expect((await post('reviewResolve', o.id, {}, updater.cookie)).status).toBe(422);
    expect((await post('reviewResolve', o.id, { note: ' ' }, updater.cookie)).status).toBe(422);
    expect((await post('reviewResolve', o.id, { note: 'fine' }, updater.cookie)).status).toBe(409);
    const unknown = await post('reviewResolve', crypto.randomUUID(), { note: 'x' }, updater.cookie);
    expect(unknown.status).toBe(404);
    for (const cookie of [reader.cookie, canceller.cookie, '']) {
      const res = await post('reviewResolve', o.id, { note: 'fine' }, cookie);
      expect(res.status).toBe(denied(cookie));
    }
    expect(await db().select().from(orderNotes).where(eq(orderNotes.orderId, o.id))).toEqual([]);
  });
});

describe('shipment note and delivery view (S7.5)', () => {
  let desk: { id: string; cookie: string };
  const patch = (id: string, body: unknown, cookie = desk.cookie) =>
    routes().shipmentUpdate(
      adminRequest(`/api/v1/admin/orders/${id}/shipment`, { method: 'PATCH', cookie, body }),
      withId(id) as never,
    );
  const move = (id: string, to: string) =>
    routes().shipmentTransition(
      adminRequest(`/api/v1/admin/orders/${id}/shipment/transitions`, {
        cookie: desk.cookie,
        body: { to },
      }),
      withId(id) as never,
    );
  const adminView = async (id: string) => (await (await get(id)).json()) as AdminOrderDetailView;

  beforeAll(async () => {
    desk = await signedIn(env.c.env, 'Delivery desk', ['delivery.write']);
  });

  it('sets, trims and clears the note; audits lengths only; rejects bad input', async () => {
    const o = await place();
    const res = await patch(o.id, { trackingNote: '  Courier call 055  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ orderId: o.id, trackingNote: 'Courier call 055' });
    const [row] = await db().select().from(shipments).where(eq(shipments.orderId, o.id));
    expect(row?.trackingNote).toBe('Courier call 055');
    const audits = await auditFor('order.shipment.update', o.id);
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0])).not.toContain('Courier call');

    expect((await patch(o.id, { trackingNote: '   ' })).status).toBe(200);
    const [cleared] = await db().select().from(shipments).where(eq(shipments.orderId, o.id));
    expect(cleared?.trackingNote).toBeNull();
    expect((await patch(o.id, { trackingNote: null })).status).toBe(200);

    expect((await patch(o.id, { trackingNote: 'x'.repeat(501) })).status).toBe(422);
    expect((await patch(o.id, { trackingNote: 5 })).status).toBe(422);
    expect((await patch(o.id, { trackingNote: 'a', extra: 1 })).status).toBe(422);
    expect((await patch(o.id, {}, desk.cookie)).status).toBe(422);
    expect((await patch(crypto.randomUUID(), { trackingNote: 'a' })).status).toBe(404);
    expect((await patch(o.id, { trackingNote: 'a' }, reader.cookie)).status).toBe(403);
  });

  it('shows status, note and timestamps to buyer and masked views without staff fields', async () => {
    const o = await place();
    await db().update(orders).set({ status: 'confirmed' }).where(eq(orders.id, o.id));
    expect((await patch(o.id, { trackingNote: 'Leave at the door' })).status).toBe(200);
    expect((await move(o.id, 'preparing')).status).toBe(200);
    expect((await move(o.id, 'out_for_delivery')).status).toBe(200);
    const [order] = await db().select().from(orders).where(eq(orders.id, o.id));
    for (const masked of [false, true]) {
      const view = await orderDetail(db(), order!, masked);
      expect(view.delivery).toMatchObject({
        status: 'out_for_delivery',
        trackingNote: 'Leave at the door',
        outForDeliveryAt: expect.any(String),
        readyAt: null,
        deliveredAt: null,
      });
      const text = JSON.stringify(view.delivery);
      for (const banned of ['ageChecked', 'staff', 'version', 'notes']) {
        expect(text).not.toContain(banned);
      }
      expect(
        view.timeline.some((e) => e.kind === 'delivery' && e.status === 'out_for_delivery'),
      ).toBe(true);
    }
  });

  it('returns allowedNext for courier and pickup shipments', async () => {
    const o = await place();
    expect((await adminView(o.id)).requiresAgeCheck).toBe(false);
    expect((await adminView(o.id)).allowedNext).toEqual([]); // not paid yet
    await db().update(orders).set({ status: 'confirmed' }).where(eq(orders.id, o.id));
    expect((await adminView(o.id)).allowedNext).toEqual(['preparing']);
    await move(o.id, 'preparing');
    expect((await adminView(o.id)).allowedNext).toEqual(['out_for_delivery']);
    await db()
      .update(shipments)
      .set({ type: 'pickup', pickupPointName: 'Point', pickupPointAddress: 'Addr' })
      .where(eq(shipments.orderId, o.id));
    expect((await adminView(o.id)).allowedNext).toEqual(['ready_for_pickup']);
  });
});
