import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { coupons, promotionRedemptions, promotions } from '@/db/schema';
import { signedInCustomer } from '../../helpers/customer';
import {
  added,
  createCartEnv,
  makeItem,
  readCart,
  shopRequest,
  type CartBody,
  type CartEnv,
} from './helpers';

let env: CartEnv;
let item: Awaited<ReturnType<typeof makeItem>>;
beforeAll(async () => {
  env = await createCartEnv();
  item = await makeItem(env);
});
afterAll(async () => {
  await env.close();
});

const db = () => env.c.env.handle.db;
const DAY = 86_400_000;
const clockNow = () => env.c.env.clock.now.getTime();
type View = CartBody & {
  promotion: { name: string; code: string | null; source: string } | null;
  discountMinor: number;
  savingsMinor: number;
  discountedSubtotal: { amountMinor: number };
  lines: (CartBody['lines'][number] & { discountMinor: number; discountedTotalMinor: number })[];
};
let seq = 0;

async function promo(
  o: Partial<typeof promotions.$inferInsert> & { code?: string; couponLimit?: number } = {},
) {
  const { code, couponLimit, ...rest } = o;
  const [p] = await db()
    .insert(promotions)
    .values({
      name: `Promo ${++seq}`,
      kind: 'order_percent',
      value: 1000,
      startsAt: new Date(clockNow() - DAY),
      status: 'active',
      isAutomatic: false,
      ...rest,
    })
    .returning();
  let couponId: string | null = null;
  if (code) {
    const [c] = await db()
      .insert(coupons)
      .values({ promotionId: p!.id, code, usageLimitTotal: couponLimit ?? null })
      .returning();
    couponId = c!.id;
  }
  return { id: p!.id, couponId };
}

/** An order with its lines (deferred integrity trigger), so a redemption can reference it. */
async function newOrder(): Promise<string> {
  const id = crypto.randomUUID();
  await db().transaction(async (tx) => {
    await tx.execute(sql`INSERT INTO orders (id, number, contact_email, contact_phone, contact_name,
      payment_status, payment_method, subtotal_minor, discount_minor, delivery_minor, tax_minor,
      total_minor, is_test, terms_accepted_at, locale, requires_age_check)
      VALUES (${id}::uuid, 'MG-2026-' || lpad((floor(random()*1e12))::bigint::text, 12, '0'),
      'a@example.invalid', '+994000000000', 'A', 'initiated', 'online', 1000, 0, 200, 0, 1200,
      true, now(), 'az', false)`);
    await tx.execute(sql`INSERT INTO order_lines (order_id, type, variant_id, name_snapshot,
      sku_snapshot, unit_price_minor, quantity, age_restricted)
      VALUES (${id}::uuid, 'variant', ${item.variantId}::uuid, 'n', 's', 500, 2, false)`);
  });
  return id;
}

const put = (code: unknown, cookie: string, ip?: string) =>
  env.routes.couponPut(
    shopRequest('/api/v1/cart/coupon', {
      method: 'PUT',
      body: { code },
      cookie,
      ...(ip ? { headers: { 'x-forwarded-for': ip } } : {}),
    }),
  );
const del = (cookie: string) =>
  env.routes.couponDelete(shopRequest('/api/v1/cart/coupon', { method: 'DELETE', cookie }));
const view = async (cookie: string) => (await readCart(env, cookie)) as View;
const problem = async (res: Response) =>
  (await res.json()) as { errors?: { code: string; pointer: string }[]; detail?: string };
const newCart = async (quantity = 2) =>
  (await added(env, { variantId: item.variantId, quantity })).cookie;
const subtotal = (q: number) => item.priceMinor * q;

describe('PUT/DELETE /api/v1/cart/coupon', () => {
  it('applies a coupon case-insensitively and prices the lines', async () => {
    await promo({ code: 'SAVE10' });
    const cookie = await newCart(2);
    const res = await put('  save10 ', cookie);
    expect(res.status).toBe(200);
    const v = (await res.json()) as View;
    const discount = Math.floor((subtotal(2) * 1000) / 10000);
    expect(v.promotion).toMatchObject({ code: 'SAVE10', source: 'coupon' });
    expect(v.discountMinor).toBe(discount);
    expect(v.savingsMinor).toBe(discount);
    expect(v.lines[0]!.discountMinor).toBe(discount);
    expect(v.lines[0]!.discountedTotalMinor).toBe(subtotal(2) - discount);
    expect(v.discountedSubtotal.amountMinor).toBe(subtotal(2) - discount);
    expect((await view(cookie)).promotion?.code).toBe('SAVE10');
  });

  it('removes the coupon', async () => {
    await promo({ code: 'REMOVEME' });
    const cookie = await newCart();
    await put('REMOVEME', cookie);
    const res = await del(cookie);
    expect(res.status).toBe(200);
    const v = (await res.json()) as View;
    expect(v.promotion).toBeNull();
    expect(v.discountMinor).toBe(0);
    expect((await view(cookie)).promotion).toBeNull();
  });

  it('answers unknown, draft, archived, expired, not-started and exhausted codes the same', async () => {
    const cookie = await newCart();
    await promo({ code: 'DRAFTED', status: 'draft' });
    await promo({ code: 'ARCHIVED', status: 'archived' });
    await promo({ code: 'EXPIRED1', endsAt: new Date(clockNow() - 1000) });
    await promo({ code: 'FUTURE1', startsAt: new Date(clockNow() + DAY) });
    const used = await promo({ code: 'USEDUP', couponLimit: 1 });
    await db().insert(promotionRedemptions).values({
      promotionId: used.id,
      couponId: used.couponId,
      orderId: await newOrder(),
      state: 'counted',
        countedAt: new Date(clockNow()),
    });
    const seen = new Set<string>();
    const codes = ['NOSUCHCODE', 'DRAFTED', 'ARCHIVED', 'EXPIRED1', 'FUTURE1', 'USEDUP', '!!'];
    for (const code of codes) {
      const res = await put(code, cookie);
      expect(res.status).toBe(422);
      const body = await problem(res);
      seen.add(JSON.stringify([body.errors, body.detail]));
    }
    expect(seen.size).toBe(1);
    expect(JSON.parse([...seen][0]!)[0][0]).toMatchObject({ code: 'coupon-invalid' });
    expect((await view(cookie)).promotion).toBeNull();
  });

  it('answers a distinct message only when the cart is below the minimum', async () => {
    await promo({ code: 'BIGSPEND', minOrderMinor: subtotal(1) * 10 });
    const cookie = await newCart(1);
    const res = await put('BIGSPEND', cookie);
    expect(res.status).toBe(422);
    expect((await problem(res)).errors?.[0]).toMatchObject({ code: 'coupon-below-minimum' });
    expect((await view(cookie)).promotion).toBeNull();
  });

  it('refuses a coupon without a cart', async () => {
    await promo({ code: 'NOCART' });
    const res = await put('NOCART', '');
    expect(res.status).toBe(422);
    expect((await problem(res)).errors?.[0]?.code).toBe('coupon-invalid');
  });

  it('rejects a malformed body', async () => {
    const cookie = await newCart();
    expect((await put(123, cookie)).status).toBe(422);
    expect((await put('', cookie)).status).toBe(422);
  });

  it('rate-limits attempts per cart and per IP', async () => {
    const cookie = await newCart();
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) statuses.push((await put(`NOPE${i}X`, cookie)).status);
    expect(statuses.every((s) => s === 422)).toBe(true);
    const last = await put('NOPE', cookie);
    expect(last.status).toBe(429);
    expect(last.headers.get('retry-after')).toBeTruthy();

    const ip = '203.0.113.77';
    const out: number[] = [];
    for (let i = 0; i < 21; i++) out.push((await put('NOPE', await newCart(1), ip)).status);
    expect(out.slice(0, 20).every((s) => s === 422)).toBe(true);
    expect(out[20]).toBe(429);
  });

  it('works for a customer cart', async () => {
    await promo({ code: 'CUSTOMER5', kind: 'order_fixed', value: 50 });
    const customer = await signedInCustomer(env.customers);
    await added(env, { variantId: item.variantId, quantity: 1 }, customer.cookie);
    const res = await put('CUSTOMER5', customer.cookie);
    expect(res.status).toBe(200);
    const v = (await res.json()) as View;
    expect(v.discountMinor).toBe(Math.min(50, subtotal(1)));
    expect((await view(customer.cookie)).promotion?.code).toBe('CUSTOMER5');
  });
});

describe('cart promotion pricing', () => {
  it('shows an automatic promotion; a coupon replaces it only when larger', async () => {
    await promo({ status: 'draft', isAutomatic: true, value: 9000, name: 'DRAFT-AUTO' });
    await promo({ status: 'archived', isAutomatic: true, value: 9000, name: 'ARCHIVED-AUTO' });
    await promo({
      isAutomatic: true,
      value: 9000,
      name: 'EXPIRED-AUTO',
      endsAt: new Date(clockNow() - 1000),
    });
    const auto = await promo({ isAutomatic: true, value: 500, name: 'AUTO-5' });
    const cookie = await newCart(2);
    const v = await view(cookie);
    expect(v.promotion).toEqual({ name: 'AUTO-5', code: null, source: 'automatic' });
    expect(v.discountMinor).toBe(Math.floor((subtotal(2) * 500) / 10000));

    await promo({ code: 'SMALLER', value: 100 });
    await promo({ code: 'LARGER', value: 2000 });
    const small = await put('SMALLER', cookie);
    expect(small.status).toBe(200);
    expect(((await small.json()) as View).promotion?.source).toBe('automatic');
    const large = (await (await put('LARGER', cookie)).json()) as View;
    expect(large.promotion).toMatchObject({ code: 'LARGER', source: 'coupon' });
    expect(large.discountMinor).toBe(Math.floor((subtotal(2) * 2000) / 10000));

    await db().update(promotions).set({ status: 'archived' }).where(eq(promotions.id, auto.id));
  });
});
