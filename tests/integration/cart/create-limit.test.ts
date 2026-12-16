import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cartLines, carts } from '@/db/schema';
import { CART_CREATE_LIMIT, purgeExpiredGuestCarts } from '@/server/cart';
import { freshIp } from '../../helpers/staff';
import { added, createCartEnv, makeItem, shopRequest, type CartEnv } from './helpers';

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
const cartRows = async () => (await db().select({ id: carts.id }).from(carts)).length;
const add = (ip: string, cookie = '') =>
  env.routes.lineCreate(
    shopRequest('/api/v1/cart/lines', {
      method: 'POST',
      body: { variantId: item.variantId, quantity: 1 },
      cookie,
      headers: { 'x-forwarded-for': ip },
    }),
  );

describe('guest cart creation limit', () => {
  it('answers 429 to the 31st new cart of an IP and leaves existing carts alone', async () => {
    const ip = freshIp();
    let cookie = '';
    for (let i = 0; i < CART_CREATE_LIMIT; i++) {
      const res = await add(ip);
      expect(res.status).toBe(201);
      cookie = res.headers.get('set-cookie')!.split(';', 1)[0]!;
    }
    const before = await cartRows();

    const res = await add(ip);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await cartRows()).toBe(before);

    expect((await add(ip, cookie)).status).toBe(201);
    expect((await add(freshIp())).status).toBe(201);
  });

  it('fails closed with 503 and creates nothing when the counter cannot be written', async () => {
    const before = await cartRows();
    await db().execute(sql`ALTER TABLE rate_limits RENAME TO rate_limits_off`);
    try {
      expect((await add(freshIp())).status).toBe(503);
    } finally {
      await db().execute(sql`ALTER TABLE rate_limits_off RENAME TO rate_limits`);
    }
    expect(await cartRows()).toBe(before);
  });
});

describe('expired guest cart purge', () => {
  it('deletes only expired guest carts, with their lines', async () => {
    await added(env, { variantId: item.variantId, quantity: 1 });
    const live = (await db().select({ id: carts.id }).from(carts)).map((c) => c.id);
    expect(await purgeExpiredGuestCarts(db(), new Date(0))).toBe(0);

    const [stale] = live;
    await db()
      .update(carts)
      .set({ expiresAt: new Date(0) })
      .where(eq(carts.id, stale!));
    expect(await purgeExpiredGuestCarts(db(), env.c.env.deps.now?.() ?? new Date())).toBe(1);
    expect(await cartRows()).toBe(live.length - 1);
    expect(await db().select().from(cartLines).where(eq(cartLines.cartId, stale!))).toEqual([]);
  });
});
