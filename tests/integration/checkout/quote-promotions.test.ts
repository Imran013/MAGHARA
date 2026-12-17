import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { coupons, promotions } from '@/db/schema';
import { createDeliveryRoutes } from '@/server/delivery';
import { added, makeItem, shopRequest } from '../cart/helpers';
import {
  clearRateLimits,
  createCheckoutEnv,
  orderBody,
  orderByNumber,
  placeOrder,
  type CheckoutEnv,
} from './helpers';

/** Delivery quote prices the cart promotion per method; placement charges the same total (MG-214). */
let env: CheckoutEnv;
let item: Awaited<ReturnType<typeof makeItem>>;
let quoteRoute: ReturnType<typeof createDeliveryRoutes>['quote'];
const DELIVERY = 700;
const DAY = 86_400_000;
let seq = 0;

beforeAll(async () => {
  env = await createCheckoutEnv();
  item = await makeItem(env);
  quoteRoute = createDeliveryRoutes({
    deps: env.c.env.deps,
    limiter: { hit: () => undefined },
  }).quote;
});
afterAll(async () => {
  await env.close();
});
beforeEach(() => clearRateLimits(env));

const db = () => env.c.env.handle.db;

async function promo(kind: 'order_percent' | 'order_fixed' | 'free_delivery', value: number | null) {
  const code = `Q${++seq}X${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const [p] = await db()
    .insert(promotions)
    .values({
      name: `Quote promo ${seq}`,
      kind,
      value,
      startsAt: new Date(env.c.env.clock.now.getTime() - DAY),
      status: 'active',
      isAutomatic: false,
    })
    .returning();
  await db().insert(coupons).values({ promotionId: p!.id, code });
  return code;
}

async function cart(code?: string) {
  const cookie = (await added(env, { variantId: item.variantId, quantity: 2 })).cookie;
  if (code) {
    const res = await env.routes.couponPut(
      shopRequest('/api/v1/cart/coupon', { method: 'PUT', body: { code }, cookie }),
    );
    expect(res.status).toBe(200);
  }
  return cookie;
}

interface Money {
  amountMinor: number;
}
interface Quoted {
  subtotal: Money;
  methods: {
    methodId: string;
    price: Money;
    deliveryDiscount: Money;
    discount: Money;
    total: Money;
  }[];
}
async function quote(cookie: string): Promise<Quoted['methods'][number]> {
  const res = await quoteRoute(
    shopRequest('/api/v1/delivery/quote', {
      method: 'POST',
      body: { address: { city: 'Bakı' } },
      cookie,
    }),
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as Quoted;
  const m = body.methods.find((x) => x.methodId === env.courierId);
  expect(m).toBeDefined();
  return m!;
}

async function placedTotal(cookie: string, total: number) {
  const res = await placeOrder(env, orderBody(env, total), cookie, {
    'idempotency-key': crypto.randomUUID(),
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { orderNumber: string };
  return (await orderByNumber(env, body.orderNumber)).totalMinor;
}

describe('quote total equals placed total', () => {
  it('free delivery: waives the real fee in the quote and at placement', async () => {
    const cookie = await cart(await promo('free_delivery', null));
    const m = await quote(cookie);
    expect(m.price.amountMinor).toBe(DELIVERY);
    expect(m.deliveryDiscount.amountMinor).toBe(DELIVERY);
    expect(m.discount.amountMinor).toBe(0);
    expect(m.total.amountMinor).toBe(item.priceMinor * 2);
    expect(await placedTotal(cookie, m.total.amountMinor)).toBe(m.total.amountMinor);
  });

  it('percent: discounts the order in the quote and at placement', async () => {
    const cookie = await cart(await promo('order_percent', 1000));
    const m = await quote(cookie);
    const discount = Math.floor((item.priceMinor * 2) / 10);
    expect(m.discount.amountMinor).toBe(discount);
    expect(m.deliveryDiscount.amountMinor).toBe(0);
    expect(m.total.amountMinor).toBe(item.priceMinor * 2 - discount + DELIVERY);
    expect(await placedTotal(cookie, m.total.amountMinor)).toBe(m.total.amountMinor);
  });

  it('no promotion: fields equal the plain figures', async () => {
    const cookie = await cart();
    const m = await quote(cookie);
    expect(m.discount.amountMinor).toBe(0);
    expect(m.deliveryDiscount.amountMinor).toBe(0);
    expect(m.total.amountMinor).toBe(item.priceMinor * 2 + DELIVERY);
    expect(await placedTotal(cookie, m.total.amountMinor)).toBe(m.total.amountMinor);
  });

  it('no cart: total is the bare fee', async () => {
    const m = await quote('');
    expect(m.total.amountMinor).toBe(DELIVERY);
    expect(m.discount.amountMinor).toBe(0);
  });
});
