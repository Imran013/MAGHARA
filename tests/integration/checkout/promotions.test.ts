import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  carts,
  coupons,
  orderLines,
  orders,
  payments,
  promotionRedemptions,
  promotions,
} from '@/db/schema';
import { createLogger } from '@/server/http';
import { expireOrders, transitionOrder } from '@/server/orders';
import { added, makeItem, shopRequest } from '../cart/helpers';
import {
  clearRateLimits,
  createCheckoutEnv,
  orderBody,
  orderByNumber,
  placeOrder,
  type CheckoutEnv,
} from './helpers';

/** Promotion pricing and redemption lifecycle at order placement (MG-209). Synthetic data only. */
let env: CheckoutEnv;
let item: Awaited<ReturnType<typeof makeItem>>;
const DELIVERY = 700;
const DAY = 86_400_000;
const silent = createLogger('silent');
let seq = 0;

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

async function promo(
  kind: 'order_percent' | 'order_fixed' | 'free_delivery',
  value: number | null,
  o: { usageLimitTotal?: number } = {},
) {
  const code = `P${++seq}X${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const [p] = await db()
    .insert(promotions)
    .values({
      name: `Promo ${seq}`,
      kind,
      value,
      startsAt: new Date(now().getTime() - DAY),
      status: 'active',
      isAutomatic: false,
      ...o,
    })
    .returning();
  await db().insert(coupons).values({ promotionId: p!.id, code });
  return { id: p!.id, code };
}

async function cartWithCoupon(code: string, quantity = 2) {
  const cookie = (await added(env, { variantId: item.variantId, quantity })).cookie;
  const res = await env.routes.couponPut(
    shopRequest('/api/v1/cart/coupon', { method: 'PUT', body: { code }, cookie }),
  );
  expect(res.status).toBe(200);
  return cookie;
}

const place = (cookie: string, amount: number, key = crypto.randomUUID()) =>
  placeOrder(env, orderBody(env, amount), cookie, { 'idempotency-key': key });
const created = async (res: Response) => {
  expect(res.status).toBe(201);
  const body = (await res.json()) as { orderNumber: string };
  return orderByNumber(env, body.orderNumber);
};
const redemption = async (orderId: string) =>
  (
    await db().select().from(promotionRedemptions).where(eq(promotionRedemptions.orderId, orderId))
  )[0];
const redemptionsOf = (promotionId: string) =>
  db().select().from(promotionRedemptions).where(eq(promotionRedemptions.promotionId, promotionId));
const sub = (q: number) => item.priceMinor * q;

describe('totals and snapshots', () => {
  it('percent: discounts the order, snapshots promotion, coupon and line share, reserves usage', async () => {
    const p = await promo('order_percent', 1000);
    const cookie = await cartWithCoupon(p.code);
    const discount = Math.floor(sub(2) / 10);
    const order = await created(await place(cookie, sub(2) - discount + DELIVERY));
    expect(order).toMatchObject({
      subtotalMinor: sub(2),
      discountMinor: discount,
      deliveryMinor: DELIVERY,
      totalMinor: sub(2) - discount + DELIVERY,
      promotionId: p.id,
      couponCode: p.code,
    });
    expect(order.couponId).not.toBeNull();
    expect(order.promotionName).toBe(`Promo ${seq}`);
    const lines = await db().select().from(orderLines).where(eq(orderLines.orderId, order.id));
    expect(lines.reduce((s, l) => s + l.lineDiscountMinor, 0)).toBe(discount);
    expect((await redemption(order.id))?.state).toBe('reserved');
  });

  it('fixed: discounts by the fixed amount', async () => {
    const p = await promo('order_fixed', 100);
    const cookie = await cartWithCoupon(p.code);
    const order = await created(await place(cookie, sub(2) - 100 + DELIVERY));
    expect(order).toMatchObject({ discountMinor: 100, totalMinor: sub(2) - 100 + DELIVERY });
  });

  it('free delivery: waives the real delivery fee on the order', async () => {
    const p = await promo('free_delivery', null);
    const cookie = await cartWithCoupon(p.code);
    const order = await created(await place(cookie, sub(2)));
    expect(order).toMatchObject({ discountMinor: 0, deliveryMinor: 0, totalMinor: sub(2) });
  });

  it('answers 409 cart-changed when the client total ignores the discount', async () => {
    const p = await promo('order_fixed', 100);
    const cookie = await cartWithCoupon(p.code);
    const res = await place(cookie, sub(2) + DELIVERY);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { type: string }).type).toMatch(/cart-changed$/);
  });
});

describe('limits and replay', () => {
  it('fails cleanly when another order used the last slot, creating no order', async () => {
    const p = await promo('order_fixed', 100, { usageLimitTotal: 1 });
    const a = await cartWithCoupon(p.code);
    const b = await cartWithCoupon(p.code);
    const amount = sub(2) - 100 + DELIVERY;
    await created(await place(a, amount));
    const before = (await db().select().from(orders)).length;
    const res = await place(b, amount);
    expect(res.status).toBe(409);
    expect((await db().select().from(orders)).length).toBe(before);
  });

  it('concurrent placements respect a limit of one', async () => {
    const p = await promo('order_fixed', 100, { usageLimitTotal: 1 });
    const a = await cartWithCoupon(p.code);
    const b = await cartWithCoupon(p.code);
    const amount = sub(2) - 100 + DELIVERY;
    const out = await Promise.all([place(a, amount), place(b, amount)]);
    expect(out.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await redemptionsOf(p.id)).toHaveLength(1);
  });

  it('replays with the same key without a second reservation', async () => {
    const p = await promo('order_fixed', 100);
    const cookie = await cartWithCoupon(p.code);
    const key = crypto.randomUUID();
    const amount = sub(2) - 100 + DELIVERY;
    expect((await place(cookie, amount, key)).status).toBe(201);
    expect((await place(cookie, amount, key)).status).toBe(201);
    expect(await redemptionsOf(p.id)).toHaveLength(1);
  });
});

describe('lifecycle', () => {
  it('counts once when paid and clears the cart coupon on conversion', async () => {
    const p = await promo('order_fixed', 100);
    const cookie = await cartWithCoupon(p.code);
    const res = await place(cookie, sub(2) - 100 + DELIVERY);
    const order = await created(res);
    const oa = res.headers.get('set-cookie')!.split(';', 1)[0]!;
    const [payment] = await db().select().from(payments).where(eq(payments.orderId, order.id));
    const decide = await env.paymentRoutes.sandboxDecide(
      shopRequest(`/api/v1/payments/sandbox/${payment!.id}`, {
        method: 'POST',
        body: { decision: 'approve' },
        cookie: `${cookie}; ${oa}`,
      }),
      { params: Promise.resolve({ paymentId: payment!.id }) },
    );
    expect(decide.status).toBe(200);
    expect((await redemption(order.id))?.state).toBe('counted');
    const [cart] = await db().select().from(carts).where(eq(carts.id, order.cartId!));
    expect(cart).toMatchObject({ status: 'converted', couponId: null });
  });

  it('releases on cancel', async () => {
    const p = await promo('order_fixed', 100, { usageLimitTotal: 1 });
    const cookie = await cartWithCoupon(p.code);
    const order = await created(await place(cookie, sub(2) - 100 + DELIVERY));
    await db().transaction((tx) =>
      transitionOrder(
        tx,
        { id: order.id, status: 'pending_payment' },
        'cancelled',
        { type: 'system' },
        now(),
      ),
    );
    expect((await redemption(order.id))?.state).toBe('released');
  });

  it('releases on expiry', async () => {
    const p = await promo('order_fixed', 100, { usageLimitTotal: 1 });
    const cookie = await cartWithCoupon(p.code);
    const order = await created(await place(cookie, sub(2) - 100 + DELIVERY));
    await expireOrders(db(), new Date(now().getTime() + 2 * 60 * 60 * 1000), silent);
    expect((await redemption(order.id))?.state).toBe('released');
  });
});
