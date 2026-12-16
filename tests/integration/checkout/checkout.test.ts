import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  carts,
  inventoryMovements,
  orderLines,
  orderStatusEvents,
  orders,
  productVariants,
  products,
  shipments,
  stockReservations,
  storeSettings,
} from '@/db/schema';
import { AGE_ATTESTATION_VERSION } from '@/contracts/checkout';
import { createLogger } from '@/server/http';
import { expireOrders } from '@/server/orders';
import { signedInCustomer } from '../../helpers/customer';
import { adminRequest, signedIn, withId } from '../../helpers/staff';
import { added, makeGiftBox, makeItem, makePackaging, shopRequest } from '../cart/helpers';
import { makeCategory, makePublishable, lifecycle, adjustStock } from '../catalog-products/helpers';
import {
  cartWith,
  clearRateLimits,
  createCheckoutEnv,
  orderBody,
  orderByNumber,
  placeOrder,
  status,
  stockOf,
  tokenRows,
  type CheckoutEnv,
} from './helpers';

let env: CheckoutEnv;
let item: Awaited<ReturnType<typeof makeItem>>;
const DELIVERY = 700;
const silent = createLogger('silent');

beforeAll(async () => {
  env = await createCheckoutEnv();
  item = await makeItem(env);
});
afterAll(async () => {
  await env.close();
});
beforeEach(() => clearRateLimits(env));

const db = () => env.c.env.handle.db;
const now = () => env.c.env.clock.now;
const total = (quantity = 1) => item.priceMinor * quantity + DELIVERY;
const orderCount = async () => (await db().select({ id: orders.id }).from(orders)).length;
const problem = async (res: Response) =>
  (await res.json()) as {
    type: string;
    cart?: { lines: unknown[] };
    errors?: { pointer: string; code: string }[];
  };
const slug = async (res: Response) => (await problem(res)).type.split('/').pop();
const place = async (cookie: string, amount = total(), extra: Record<string, unknown> = {}) => {
  const res = await placeOrder(env, orderBody(env, amount, extra), cookie);
  if (res.status !== 201) throw new Error(`place ${res.status} ${await res.text()}`);
  return (await res.json()) as { orderNumber: string };
};

describe('order placement (S5.3, S5.5)', () => {
  it('snapshots lines, totals and shipment, reserves stock and sets the order-access cookie', async () => {
    const before = await stockOf(env, item.itemId);
    const cart = await cartWith(env, item.variantId, 2);
    const res = await placeOrder(env, orderBody(env, total(2)), cart);
    expect(res.status).toBe(201);
    const text = await res.text();
    const body = JSON.parse(text) as { orderNumber: string };
    expect(body).toEqual({
      orderNumber: expect.stringMatching(/^MG-2026-\d{6}$/),
      total: { amountMinor: total(2), currency: 'AZN' },
      paymentRedirectUrl: expect.stringMatching(/\/odenis\/sandbox\/[0-9a-f-]{36}$/),
    });

    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(
      /^__Host-mg_oa=[A-Z2-7]+; Max-Age=604800; Path=\/; Secure; HttpOnly; SameSite=Lax$/,
    );
    const token = cookie.split(';', 1)[0]!.split('=')[1]!;
    expect(text).not.toContain(token);
    expect((await tokenRows(env)).some((r) => r.tokenHash.toString().includes(token))).toBe(false);

    const order = await orderByNumber(env, body.orderNumber);
    expect(order).toMatchObject({
      status: 'pending_payment',
      paymentStatus: 'pending',
      subtotalMinor: item.priceMinor * 2,
      deliveryMinor: DELIVERY,
      totalMinor: total(2),
      isTest: true,
      locale: 'az',
      requiresAgeCheck: false,
      ageAttestedAt: null,
    });
    const [line] = await db().select().from(orderLines).where(eq(orderLines.orderId, order.id));
    expect(line).toMatchObject({ unitPriceMinor: item.priceMinor, quantity: 2 });
    expect(line!.nameSnapshot.length).toBeGreaterThan(0);
    expect(line!.skuSnapshot.length).toBeGreaterThan(0);
    const [shipment] = await db().select().from(shipments).where(eq(shipments.orderId, order.id));
    expect(shipment).toMatchObject({ type: 'courier', priceMinor: DELIVERY });
    const [reservation] = await db()
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.orderId, order.id));
    expect(reservation).toMatchObject({ quantity: 2, status: 'active' });
    expect(reservation!.expiresAt.getTime()).toBe(now().getTime() + 30 * 60_000);
    expect((await stockOf(env, item.itemId)).reserved).toBe(before.reserved + 2);
    const events = await db()
      .select()
      .from(orderStatusEvents)
      .where(eq(orderStatusEvents.orderId, order.id));
    expect(events.map((e) => `${e.kind}:${e.toStatus}`).sort()).toEqual([
      'order:pending_payment',
      'payment:initiated',
      'payment:pending',
    ]);
  });

  it('reserves every gift box part and the packaging', async () => {
    const part = await makeItem(env, 10);
    const packagingId = await makePackaging(env, 10);
    const box = await makeGiftBox(env, packagingId, part.variantId, 2);
    const cart = await cartWith(env, box.variantId, 3);
    const placed = await place(cart, 4500 * 3 + DELIVERY);
    const order = await orderByNumber(env, placed.orderNumber);
    const held = await db()
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.orderId, order.id));
    expect(held.map((r) => r.quantity).sort()).toEqual([3, 6]);
  });

  it('snapshots a custom box with its children', async () => {
    const part = await makeItem(env, 10);
    const packagingId = await makePackaging(env, 10);
    const { cart, cookie } = await added(env, {
      type: 'custom_box',
      packagingId,
      items: [{ variantId: part.variantId, quantity: 2 }],
    });
    const placed = await place(cookie, cart.subtotal.amountMinor + DELIVERY);
    const order = await orderByNumber(env, placed.orderNumber);
    const [line] = await db().select().from(orderLines).where(eq(orderLines.orderId, order.id));
    expect(line).toMatchObject({ type: 'custom_box', unitPriceMinor: 500 + part.priceMinor * 2 });
    expect((await stockOf(env, part.itemId)).reserved).toBe(2);
  });

  it('refuses client-sent money and status fields (VC-M5-01)', async () => {
    const cart = await cartWith(env, item.variantId);
    const before = await orderCount();
    for (const extra of [
      { totalMinor: 1 },
      { discountMinor: 1 },
      { deliveryMinor: 0 },
      { currency: 'USD' },
      { status: 'confirmed' },
      { isTest: false },
    ]) {
      const res = await placeOrder(env, orderBody(env, total(), extra), cart);
      expect(res.status, JSON.stringify(extra)).toBe(422);
    }
    expect(await orderCount()).toBe(before);
  });

  it('answers 409 cart-changed with the current cart when a price changed', async () => {
    const own = await makeItem(env, 5);
    const cart = await cartWith(env, own.variantId);
    await db()
      .update(productVariants)
      .set({ priceMinor: own.priceMinor + 100 })
      .where(eq(productVariants.id, own.variantId));
    const res = await placeOrder(env, orderBody(env, own.priceMinor + DELIVERY), cart);
    expect(res.status).toBe(409);
    const body = await problem(res);
    expect(body.type).toContain('/cart-changed');
    expect(body.cart!.lines).toHaveLength(1);
    expect((await stockOf(env, own.itemId)).reserved).toBe(0);
    await place(cart, own.priceMinor + 100 + DELIVERY);
  });

  it('answers 409 out-of-stock when another order took the last unit, changing nothing', async () => {
    const own = await makeItem(env, 1);
    const first = await cartWith(env, own.variantId);
    const second = await cartWith(env, own.variantId);
    await place(first, own.priceMinor + DELIVERY);
    const before = await orderCount();
    const res = await placeOrder(env, orderBody(env, own.priceMinor + DELIVERY), second);
    expect(res.status).toBe(409);
    expect(await slug(res)).toBe('out-of-stock');
    expect(await orderCount()).toBe(before);
    expect(await stockOf(env, own.itemId)).toEqual({ onHand: 1, reserved: 1 });
  });

  it('rejects an empty cart, a bad address and a method that is not offered', async () => {
    const empty = await placeOrder(env, orderBody(env, total()), '');
    expect((await problem(empty)).errors?.[0]?.code).toBe('empty_cart');
    const cart = await cartWith(env, item.variantId);
    const cases: [Record<string, unknown>, string][] = [
      [{ address: { city: 'Gəncə', streetLine: 'x' } }, '/body/deliveryMethodId'],
      [{ address: { city: 'Bakı' } }, '/body/address/streetLine'],
      [{ deliveryMethodId: crypto.randomUUID() }, '/body/deliveryMethodId'],
      [{ pickupPointId: crypto.randomUUID() }, '/body/pickupPointId'],
    ];
    for (const [extra, pointer] of cases) {
      const res = await placeOrder(env, orderBody(env, total(), extra), cart);
      expect(res.status).toBe(422);
      expect((await problem(res)).errors?.[0]?.pointer).toBe(pointer);
    }
  });

  it('follows the guest checkout setting; customers can still order', async () => {
    const set = (value: boolean) =>
      db()
        .update(storeSettings)
        .set({ value })
        .where(eq(storeSettings.key, 'store.guest_checkout_enabled'));
    await set(false);
    try {
      const guest = await cartWith(env, item.variantId);
      expect((await placeOrder(env, orderBody(env, total()), guest)).status).toBe(401);
      const customer = await signedInCustomer(env.customers);
      await cartWith(env, item.variantId, 1, customer.cookie);
      const res = await placeOrder(env, orderBody(env, total()), customer.cookie);
      expect(res.status).toBe(201);
      expect(res.headers.get('set-cookie')).toBeNull();
    } finally {
      await set(true);
    }
  });

  it('applies CSRF to placement (VC-M5-08)', async () => {
    const cart = await cartWith(env, item.variantId);
    const before = await orderCount();
    for (const headers of [
      { origin: 'https://evil.example' },
      { 'sec-fetch-site': 'cross-site' },
      { 'content-type': 'text/plain' },
    ]) {
      const res = await placeOrder(env, orderBody(env, total()), cart, headers);
      expect(res.status).toBe(403);
    }
    expect(await orderCount()).toBe(before);
  });
});

describe('idempotency (VC-M5-03)', () => {
  it('requires a UUID key', async () => {
    const cart = await cartWith(env, item.variantId);
    const res = await env.checkout.orderCreate(
      shopRequest('/api/v1/checkout/orders', {
        method: 'POST',
        body: orderBody(env, total()),
        cookie: cart,
      }),
    );
    expect(res.status).toBe(422);
    const bad = await placeOrder(env, orderBody(env, total()), cart, { 'idempotency-key': 'x' });
    expect(bad.status).toBe(422);
  });

  it('replays one order with a fresh access cookie, and rejects another body', async () => {
    const cart = await cartWith(env, item.variantId);
    const headers = { 'idempotency-key': crypto.randomUUID() };
    const before = await orderCount();
    const first = await placeOrder(env, orderBody(env, total()), cart, headers);
    const again = await placeOrder(env, orderBody(env, total()), cart, headers);
    expect([first.status, again.status]).toEqual([201, 201]);
    const body = (await first.json()) as { orderNumber: string };
    expect(await again.json()).toEqual(body);
    expect(await orderCount()).toBe(before + 1);
    const cookie = again.headers.get('set-cookie')!.split(';', 1)[0]!;
    expect((await status(env, body.orderNumber, cookie)).status).toBe(200);

    const other = await placeOrder(env, orderBody(env, total() + 1), cart, headers);
    expect(other.status).toBe(422);
    expect(await slug(other)).toBe('idempotency-key-reused');
  });

  it('never replays across actors', async () => {
    const headers = { 'idempotency-key': crypto.randomUUID() };
    const a = await place(await cartWith(env, item.variantId));
    const first = await cartWith(env, item.variantId);
    const second = await cartWith(env, item.variantId);
    const one = await placeOrder(env, orderBody(env, total()), first, headers);
    const two = await placeOrder(env, orderBody(env, total()), second, headers);
    const numbers = [
      a.orderNumber,
      ((await one.json()) as { orderNumber: string }).orderNumber,
      ((await two.json()) as { orderNumber: string }).orderNumber,
    ];
    expect(new Set(numbers).size).toBe(3);
  });

  it('keeps no record of a failed attempt, so the same key works after a fix', async () => {
    const own = await makeItem(env, 1);
    const cart = await cartWith(env, own.variantId);
    const headers = { 'idempotency-key': crypto.randomUUID() };
    const body = orderBody(env, own.priceMinor + DELIVERY);
    await db()
      .update(products)
      .set({ soldSeparately: false })
      .where(eq(products.id, own.productId));
    expect((await placeOrder(env, body, cart, headers)).status).toBe(409);
    await db().update(products).set({ soldSeparately: true }).where(eq(products.id, own.productId));
    expect((await placeOrder(env, body, cart, headers)).status).toBe(201);
  });
});

describe('abuse limits (VC-M5-06)', () => {
  it('rejects a fourth open order of one cart and of one customer', async () => {
    const guest = await cartWith(env, item.variantId);
    for (let i = 0; i < 3; i += 1) await place(guest);
    const fourth = await placeOrder(env, orderBody(env, total()), guest);
    expect(fourth.status).toBe(409);

    const customer = await signedInCustomer(env.customers);
    await cartWith(env, item.variantId, 1, customer.cookie);
    for (let i = 0; i < 3; i += 1) await place(customer.cookie);
    expect((await placeOrder(env, orderBody(env, total()), customer.cookie)).status).toBe(409);
  });

  it('limits one IP to 10 attempts per hour with Retry-After', async () => {
    const headers = { 'x-forwarded-for': '203.0.113.50' };
    for (let i = 0; i < 10; i += 1) {
      const res = await placeOrder(env, orderBody(env, total()), '', headers);
      expect(res.status).toBe(422);
    }
    const res = await placeOrder(env, orderBody(env, total()), '', headers);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

describe('expiry (S5.4)', () => {
  it('releases the stock once after the TTL and marks the order expired', async () => {
    const own = await makeItem(env, 3);
    const cart = await cartWith(env, own.variantId, 2);
    const placed = await place(cart, own.priceMinor * 2 + DELIVERY);
    const early = new Date(now().getTime() + 29 * 60_000);
    await expireOrders(db(), early, silent);
    expect((await stockOf(env, own.itemId)).reserved).toBe(2);

    const late = new Date(now().getTime() + 31 * 60_000);
    expect(await expireOrders(db(), late, silent)).toBeGreaterThan(0);
    expect(await expireOrders(db(), late, silent)).toBe(0);
    const order = await orderByNumber(env, placed.orderNumber);
    expect(order).toMatchObject({ status: 'expired', paymentStatus: 'expired' });
    expect(order.expiredAt).toEqual(late);
    expect(await stockOf(env, own.itemId)).toEqual({ onHand: 3, reserved: 0 });
    const moves = await db()
      .select({ type: inventoryMovements.type, delta: inventoryMovements.deltaReserved })
      .from(inventoryMovements)
      .where(eq(inventoryMovements.orderId, order.id));
    expect(moves.map((m) => `${m.type}:${m.delta}`).sort()).toEqual([
      'release:-2',
      'reservation:2',
    ]);
  });
});

describe('order access (VC-M5-07)', () => {
  it('shows status only to the holder of that order or its owning customer', async () => {
    const res = await placeOrder(env, orderBody(env, total()), await cartWith(env, item.variantId));
    const mine = (await res.json()) as { orderNumber: string };
    const cookie = res.headers.get('set-cookie')!.split(';', 1)[0]!;
    const other = await place(await cartWith(env, item.variantId));

    const ok = await status(env, mine.orderNumber, cookie);
    expect(await ok.json()).toEqual({
      orderNumber: mine.orderNumber,
      status: 'pending_payment',
      paymentStatus: 'pending',
      deliveryStatus: 'not_started',
      total: { amountMinor: total(), currency: 'AZN' },
    });
    expect((await status(env, mine.orderNumber)).status).toBe(404);
    expect((await status(env, other.orderNumber, cookie)).status).toBe(404);
    expect((await status(env, 'MG-2026-999999', cookie)).status).toBe(404);

    const owner = await signedInCustomer(env.customers);
    await cartWith(env, item.variantId, 1, owner.cookie);
    const owned = await place(owner.cookie);
    expect((await status(env, owned.orderNumber, owner.cookie)).status).toBe(200);
    const stranger = await signedInCustomer(env.customers);
    expect((await status(env, owned.orderNumber, stranger.cookie)).status).toBe(404);

    const start = now();
    env.c.env.clock.advance(8 * 24 * 60 * 60_000);
    expect((await status(env, mine.orderNumber, cookie)).status).toBe(404);
    env.c.env.clock.now = start;
  });
});

describe('age attestation and ID check (S5.6)', () => {
  const salesSwitch = (value: boolean) =>
    db()
      .insert(storeSettings)
      .values({ key: 'catalog.age_restricted_sales_enabled', value })
      .onConflictDoUpdate({ target: storeSettings.key, set: { value } });

  async function restrictedItem() {
    await salesSwitch(true);
    const category = await makeCategory(
      env.c,
      { ageRestricted: true, restrictedSalesEnabled: true },
      env.c.publisher,
    );
    const p = await makePublishable(env.c, {
      categoryIds: [category.id],
      primaryCategoryId: category.id,
    });
    const variant = p.variants[0]!;
    await adjustStock(env.c, variant.inventory!.itemId, 20);
    const res = await lifecycle(env.c, env.c.publisher, p, 'publish');
    if (res.status !== 200) throw new Error(`publish ${res.status} ${await res.text()}`);
    return { variantId: variant.id, amount: variant.priceMinor + DELIVERY };
  }
  const attest = { ageAttestation: { confirmed: true, version: AGE_ATTESTATION_VERSION } };

  it('requires the current attestation from guests and customers and re-reads the flags', async () => {
    const own = await restrictedItem();
    const customer = await signedInCustomer(env.customers);
    for (const cookie of [
      await cartWith(env, own.variantId),
      await cartWith(env, own.variantId, 1, customer.cookie),
    ]) {
      for (const extra of [
        {},
        { ageAttestation: { confirmed: false, version: AGE_ATTESTATION_VERSION } },
        { ageAttestation: { confirmed: true, version: 'old' } },
      ]) {
        const res = await placeOrder(env, orderBody(env, own.amount, extra), cookie);
        expect(res.status).toBe(422);
        expect(await slug(res)).toBe('age-attestation-required');
      }
    }

    const cart = await cartWith(env, own.variantId);
    await salesSwitch(false);
    const off = await placeOrder(env, orderBody(env, own.amount, attest), cart);
    expect(off.status).toBe(409);
    expect(await slug(off)).toBe('cart-changed');
    await salesSwitch(true);
    const placed = await place(cart, own.amount, attest);
    const order = await orderByNumber(env, placed.orderNumber);
    expect(order).toMatchObject({
      requiresAgeCheck: true,
      ageAttestationVersion: AGE_ATTESTATION_VERSION,
    });
    expect(order.ageAttestedAt).toEqual(now());
    const [line] = await db().select().from(orderLines).where(eq(orderLines.orderId, order.id));
    expect(line!.ageRestricted).toBe(true);
  });

  it('delivers such an order only with the ID check confirmed, recording the staff member', async () => {
    const own = await restrictedItem();
    const placed = await place(await cartWith(env, own.variantId), own.amount, attest);
    const order = await orderByNumber(env, placed.orderNumber);
    const operator = await signedIn(env.c.env, 'Courier desk', ['delivery.write']);
    const move = (body: unknown, cookie = operator.cookie) =>
      env.c.env.orders.shipmentTransition(
        adminRequest(`/api/v1/admin/orders/${order.id}/shipment/transitions`, { cookie, body }),
        withId(order.id) as never,
      );

    // Not paid yet: no delivery step is allowed.
    expect((await move({ to: 'preparing' })).status).toBe(409);
    await db().update(orders).set({ status: 'confirmed' }).where(eq(orders.id, order.id));
    expect((await move({ to: 'preparing' })).status).toBe(200);
    expect((await move({ to: 'ready_for_pickup' })).status).toBe(409);
    expect((await move({ to: 'out_for_delivery' })).status).toBe(200);

    for (const body of [{ to: 'delivered' }, { to: 'delivered', ageCheckConfirmed: false }]) {
      const res = await move(body);
      expect(res.status).toBe(422);
      expect((await problem(res)).errors?.[0]?.pointer).toBe('/body/ageCheckConfirmed');
    }
    const done = await move({ to: 'delivered', ageCheckConfirmed: true });
    expect(await done.json()).toEqual({
      orderId: order.id,
      status: 'completed',
      deliveryStatus: 'delivered',
    });
    const [shipment] = await db().select().from(shipments).where(eq(shipments.orderId, order.id));
    expect(shipment!.ageCheckedByStaffId).toBe(operator.id);
    expect(shipment!.ageCheckedAt).toEqual(now());
    expect((await move({ to: 'delivered', ageCheckConfirmed: true })).status).toBe(409);
  });

  it('does not touch a confirmed order when its reservation lapses', async () => {
    const placed = await place(await cartWith(env, item.variantId));
    const order = await orderByNumber(env, placed.orderNumber);
    await db().update(orders).set({ status: 'confirmed' }).where(eq(orders.id, order.id));
    await expireOrders(db(), new Date(now().getTime() + 24 * 60 * 60_000), silent);
    expect((await orderByNumber(env, placed.orderNumber)).status).toBe('confirmed');
    expect((await db().select().from(carts)).length).toBeGreaterThan(0);
  });
});

describe('route guards (VC-M5-08, api-contracts section 3)', () => {
  it('rejects cross-site and under-privileged shipment transitions without writing', async () => {
    const placed = await place(await cartWith(env, item.variantId));
    const order = await orderByNumber(env, placed.orderNumber);
    await db().update(orders).set({ status: 'confirmed' }).where(eq(orders.id, order.id));
    const operator = await signedIn(env.c.env, 'Guard courier', ['delivery.write']);
    const outsider = await signedIn(env.c.env, 'Guard reader', ['catalog.read']);
    const move = (cookie: string, headers: Record<string, string> = {}) =>
      env.c.env.orders.shipmentTransition(
        adminRequest(`/api/v1/admin/orders/${order.id}/shipment/transitions`, {
          cookie,
          headers,
          body: { to: 'preparing' },
        }),
        withId(order.id) as never,
      );

    for (const headers of [
      { origin: 'https://evil.example' },
      { 'sec-fetch-site': 'cross-site' },
      { 'content-type': 'text/plain' },
    ]) {
      expect((await move(operator.cookie, headers)).status).toBe(403);
    }
    expect((await move(outsider.cookie)).status).toBe(403);
    expect((await move('')).status).toBe(401);
    expect((await orderByNumber(env, placed.orderNumber)).deliveryStatus).toBe('not_started');
  });

  it('limits status polling to 60 per minute per order', async () => {
    const res = await placeOrder(env, orderBody(env, total()), await cartWith(env, item.variantId));
    const { orderNumber } = (await res.json()) as { orderNumber: string };
    const cookie = res.headers.get('set-cookie')!.split(';', 1)[0]!;
    for (let i = 0; i < 60; i += 1) {
      expect((await status(env, orderNumber, cookie)).status).toBe(200);
    }
    expect((await status(env, orderNumber, cookie)).status).toBe(429);
  });
});
