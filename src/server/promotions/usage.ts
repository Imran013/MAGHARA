import 'server-only';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { promotionRedemptions, promotions } from '@/db/schema';
import type { Db } from '../context';

export type ReserveResult = 'reserved' | 'already_reserved' | 'limit_reached';

export interface ReserveInput {
  promotionId: string;
  couponId?: string | null;
  orderId: string;
  customerId?: string | null;
}

const OPEN = sql`('reserved','counted')`;
const NO_LIMIT = sql`2147483647`;

/**
 * Atomic limit-checked reservation. The promotion row is locked first so concurrent reservations
 * serialise; then one conditional INSERT enforces promotion and coupon total/per-customer limits.
 * Idempotent per order id (unique order_id): a repeat returns 'already_reserved'.
 */
export async function reserveRedemption(db: Db, input: ReserveInput): Promise<ReserveResult> {
  const { promotionId, orderId } = input;
  const couponId = input.couponId ?? null;
  const customerId = input.customerId ?? null;
  return db.transaction(async (tx) => {
    const [promo] = await tx
      .select({ id: promotions.id })
      .from(promotions)
      .where(eq(promotions.id, promotionId))
      .for('update');
    if (!promo) return 'limit_reached';

    const inserted = await tx.execute(sql`
      INSERT INTO promotion_redemptions (promotion_id, coupon_id, order_id, customer_id, state)
      SELECT ${promotionId}::uuid, ${couponId}::uuid, ${orderId}::uuid, ${customerId}::uuid, 'reserved'
      WHERE (SELECT count(*) FROM promotion_redemptions
               WHERE promotion_id = ${promotionId}::uuid AND state IN ${OPEN})
            < coalesce((SELECT usage_limit_total FROM promotions WHERE id = ${promotionId}::uuid), ${NO_LIMIT})
        AND (${customerId}::uuid IS NULL OR (SELECT count(*) FROM promotion_redemptions
               WHERE promotion_id = ${promotionId}::uuid AND customer_id = ${customerId}::uuid
                 AND state IN ${OPEN})
            < coalesce((SELECT usage_limit_per_customer FROM promotions WHERE id = ${promotionId}::uuid), ${NO_LIMIT}))
        AND (${couponId}::uuid IS NULL OR (SELECT count(*) FROM promotion_redemptions
               WHERE coupon_id = ${couponId}::uuid AND state IN ${OPEN})
            < coalesce((SELECT usage_limit_total FROM coupons WHERE id = ${couponId}::uuid), ${NO_LIMIT}))
        AND (${couponId}::uuid IS NULL OR ${customerId}::uuid IS NULL OR (SELECT count(*) FROM promotion_redemptions
               WHERE coupon_id = ${couponId}::uuid AND customer_id = ${customerId}::uuid
                 AND state IN ${OPEN})
            < coalesce((SELECT usage_limit_per_customer FROM coupons WHERE id = ${couponId}::uuid), ${NO_LIMIT}))
      ON CONFLICT (order_id) DO NOTHING
      RETURNING id`);
    if ((inserted as unknown as { rows: unknown[] }).rows.length > 0) return 'reserved';

    const [existing] = await tx
      .select({ id: promotionRedemptions.id })
      .from(promotionRedemptions)
      .where(eq(promotionRedemptions.orderId, orderId));
    return existing ? 'already_reserved' : 'limit_reached';
  });
}

/** Order paid: reserved -> counted. True only on the first transition. */
export async function countRedemption(db: Db, orderId: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(promotionRedemptions)
    .set({ state: 'counted', countedAt: now })
    .where(
      and(eq(promotionRedemptions.orderId, orderId), eq(promotionRedemptions.state, 'reserved')),
    )
    .returning({ id: promotionRedemptions.id });
  return rows.length > 0;
}

/** Order cancelled or expired: frees the limit slot. True only on the first release. */
export async function releaseRedemption(db: Db, orderId: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(promotionRedemptions)
    .set({ state: 'released', releasedAt: now })
    .where(
      and(
        eq(promotionRedemptions.orderId, orderId),
        inArray(promotionRedemptions.state, ['reserved', 'counted']),
      ),
    )
    .returning({ id: promotionRedemptions.id });
  return rows.length > 0;
}
