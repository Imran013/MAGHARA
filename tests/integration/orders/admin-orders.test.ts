import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, inventoryMovements, orderStatusEvents, orders } from '@/db/schema';
import type { AdminOrderDetailView, AdminOrderListItem } from '@/contracts/orders';
import { confirmPaidOrder } from '@/server/orders';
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
const post = (name: 'transition' | 'cancel', id: string, body: unknown, cookie: string) =>
  routes()[name](
    adminRequest(`/api/v1/admin/orders/${id}/${name === 'cancel' ? 'cancel' : 'transitions'}`, {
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
