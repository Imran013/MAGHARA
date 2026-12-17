import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { orderLines, promotions, promotionTargets } from '@/db/schema';
import { loadPromoPricer } from '@/server/catalog-public/promo-price';
import { added, makeItem, readCart } from '../cart/helpers';
import {
  createCheckoutEnv,
  orderBody,
  orderByNumber,
  placeOrder,
  type CheckoutEnv,
} from '../checkout/helpers';

/** Invariant: automatic promo price on listing/PDP == cart line price == placed order line price. */
let env: CheckoutEnv;
beforeAll(async () => {
  env = await createCheckoutEnv();
});
afterAll(async () => {
  await env.close();
});

const DELIVERY = 700;

describe('automatic promotion price consistency', () => {
  for (const [kind, value] of [
    ['product_percent', 1500],
    ['product_fixed', 333],
  ] as const) {
    it(`${kind}: listing price = cart line = order line`, async () => {
      const item = await makeItem(env);
      const db = env.c.env.handle.db;
      const now = env.c.env.clock.now;
      const [p] = await db
        .insert(promotions)
        .values({
          name: 'Auto',
          kind,
          value,
          startsAt: new Date(now.getTime() - 86_400_000),
          status: 'active',
          isAutomatic: true,
        })
        .returning();
      await db.insert(promotionTargets).values({ promotionId: p!.id, productId: item.productId });

      const shown = (await loadPromoPricer(db, [item.productId], now)).priceOf(
        item.productId,
        item.priceMinor,
      );
      expect(shown).not.toBeNull();
      const unit = shown!.discountedPrice.amountMinor;
      expect(unit).toBeLessThan(item.priceMinor);

      const qty = 3;
      const cookie = (await added(env, { variantId: item.variantId, quantity: qty })).cookie;
      const cart = (await readCart(env, cookie)) as unknown as {
        lines: { discountedTotalMinor?: number | null; discountMinor?: number }[];
      };
      expect(cart.lines[0]?.discountedTotalMinor).toBe(unit * qty);

      const res = await placeOrder(env, orderBody(env, unit * qty + DELIVERY), cookie, {
        'idempotency-key': crypto.randomUUID(),
      });
      expect(res.status).toBe(201);
      const order = await orderByNumber(
        env,
        ((await res.json()) as { orderNumber: string }).orderNumber,
      );
      const [line] = await db.select().from(orderLines).where(eq(orderLines.orderId, order.id));
      expect(line!.lineTotalMinor).toBe(unit * qty);
      expect(order.totalMinor).toBe(unit * qty + DELIVERY);
    });
  }
});
