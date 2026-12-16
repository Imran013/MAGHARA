import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '@/db/driver';
import { runMigrations } from '@/db/migrate';
import { orders, stockReservations } from '@/db/schema';
import { createLogger } from '@/server/http';
import { expireOrders } from '@/server/orders';
import { makeItem } from '../cart/helpers';
import { testDatabaseUrl } from '../db/helpers';
import {
  cartWith,
  createCheckoutEnv,
  orderBody,
  placeOrder,
  stockOf,
  type CheckoutEnv,
} from './helpers';

/**
 * VC-M5-04: needs real concurrent connections, so PostgreSQL only. Skipped unless
 * TEST_DATABASE_URL is set (`npm run test:pg`).
 */
const url = testDatabaseUrl();
const BUYERS = 50;

describe.skipIf(!url)('order placement on real PostgreSQL', () => {
  let env: CheckoutEnv;
  beforeAll(async () => {
    const handle = await createDb(url!, { poolMax: 20 });
    await runMigrations(handle);
    env = await createCheckoutEnv(handle);
  }, 60_000);
  afterAll(async () => {
    await env.close();
  });

  it('sells the last unit exactly once and releases it exactly once', async () => {
    const item = await makeItem(env, 1);
    const carts: string[] = [];
    for (let i = 0; i < BUYERS; i += 1) carts.push(await cartWith(env, item.variantId));
    const body = orderBody(env, item.priceMinor + 700);

    const results = await Promise.all(
      carts.map(async (cookie) => {
        const res = await placeOrder(env, body, cookie);
        const json = (await res.json()) as { type?: string; orderNumber?: string };
        return { status: res.status, slug: json.type?.split('/').pop() };
      }),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.slug === 'out-of-stock')).toHaveLength(BUYERS - 1);
    expect(await stockOf(env, item.itemId)).toEqual({ onHand: 1, reserved: 1 });

    const db = env.c.env.handle.db;
    const [held] = await db
      .select({ orderId: stockReservations.orderId })
      .from(stockReservations)
      .where(eq(stockReservations.inventoryItemId, item.itemId));
    const late = new Date(env.c.env.clock.now.getTime() + 31 * 60_000);
    const silent = createLogger('silent');
    await Promise.all([expireOrders(db, late, silent), expireOrders(db, late, silent)]);
    expect(await stockOf(env, item.itemId)).toEqual({ onHand: 1, reserved: 0 });
    const [order] = await db.select().from(orders).where(eq(orders.id, held!.orderId));
    expect(order!.status).toBe('expired');
  }, 60_000);

  it('creates one order for concurrent retries of one Idempotency-Key', async () => {
    const item = await makeItem(env, 10);
    const cookie = await cartWith(env, item.variantId);
    const headers = { 'idempotency-key': crypto.randomUUID() };
    const body = orderBody(env, item.priceMinor + 700);
    const results = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const res = await placeOrder(env, body, cookie, headers);
        return { status: res.status, body: (await res.json()) as { orderNumber: string } };
      }),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(results.map((r) => r.body.orderNumber)).size).toBe(1);
    expect(await stockOf(env, item.itemId)).toEqual({ onHand: 10, reserved: 1 });
  }, 60_000);
});
