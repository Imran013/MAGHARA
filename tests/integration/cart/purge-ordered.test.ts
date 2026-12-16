import { expect, it } from 'vitest';
import { carts } from '@/db/schema';
import { purgeExpiredGuestCarts } from '@/server/cart';
import { cartWith, createCheckoutEnv, orderBody, placeOrder } from '../checkout/helpers';
import { makeItem } from './helpers';

it('keeps an expired guest cart that an order references', async () => {
  const env = await createCheckoutEnv();
  try {
    const item = await makeItem(env);
    const guest = await cartWith(env, item.variantId);
    const placed = await placeOrder(env, orderBody(env, item.priceMinor + 700), guest);
    expect(placed.status).toBe(201);
    const db = env.c.env.handle.db;
    await db.update(carts).set({ expiresAt: new Date(0) });
    expect(await purgeExpiredGuestCarts(db, new Date())).toBe(0);
    expect(await db.select({ id: carts.id }).from(carts)).toHaveLength(1);
  } finally {
    await env.close();
  }
});
