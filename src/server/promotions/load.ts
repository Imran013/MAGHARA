import 'server-only';
import { and, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import {
  coupons as couponsTable,
  promotionRedemptions,
  promotionTargets,
  promotions,
} from '@/db/schema';
import type { Db } from '../context';
import type { PromotionInput } from './evaluate';

const OPEN = ['reserved', 'counted'];

export interface LoadPromotionsInput {
  now: Date;
  /** Normalised coupon code the cart holds or is trying; null when none. */
  code: string | null;
  customerId: string | null;
}

/**
 * Promotions the storefront may price right now: status `active`, inside their window, and not
 * out of usage (promotion total / per customer). Only the entered coupon is loaded, and it is
 * dropped when its own coupon-level limit is used up, so an exhausted code prices as unknown.
 */
export async function loadPromotionsForCart(
  db: Db,
  input: LoadPromotionsInput,
): Promise<PromotionInput[]> {
  const { now, code, customerId } = input;
  const rows = await db
    .select()
    .from(promotions)
    .where(
      and(
        eq(promotions.status, 'active'),
        lte(promotions.startsAt, now),
        or(isNull(promotions.endsAt), gt(promotions.endsAt, now)),
      ),
    );
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const targets = await db
    .select()
    .from(promotionTargets)
    .where(inArray(promotionTargets.promotionId, ids));
  const used = await db
    .select({
      promotionId: promotionRedemptions.promotionId,
      total: sql<number>`count(*)::int`,
      mine: sql<number>`(count(*) FILTER (WHERE ${promotionRedemptions.customerId} = ${customerId}::uuid))::int`,
    })
    .from(promotionRedemptions)
    .where(
      and(
        inArray(promotionRedemptions.promotionId, ids),
        inArray(promotionRedemptions.state, OPEN),
      ),
    )
    .groupBy(promotionRedemptions.promotionId);

  const coupon = code
    ? (await db.select().from(couponsTable).where(eq(couponsTable.code, code)))[0]
    : undefined;
  let couponOpen = coupon !== undefined;
  if (coupon) {
    const [c] = await db
      .select({
        total: sql<number>`count(*)::int`,
        mine: sql<number>`(count(*) FILTER (WHERE ${promotionRedemptions.customerId} = ${customerId}::uuid))::int`,
      })
      .from(promotionRedemptions)
      .where(
        and(
          eq(promotionRedemptions.couponId, coupon.id),
          inArray(promotionRedemptions.state, OPEN),
        ),
      );
    couponOpen =
      (coupon.usageLimitTotal === null || (c?.total ?? 0) < coupon.usageLimitTotal) &&
      (customerId === null ||
        coupon.usageLimitPerCustomer === null ||
        (c?.mine ?? 0) < coupon.usageLimitPerCustomer);
  }

  return rows
    .filter((p) => {
      const u = used.find((x) => x.promotionId === p.id);
      if (p.usageLimitTotal !== null && (u?.total ?? 0) >= p.usageLimitTotal) return false;
      return (
        customerId === null ||
        p.usageLimitPerCustomer === null ||
        (u?.mine ?? 0) < p.usageLimitPerCustomer
      );
    })
    .map((p): PromotionInput => ({
      id: p.id,
      name: p.name,
      kind: p.kind as PromotionInput['kind'],
      value: p.value,
      minOrderMinor: p.minOrderMinor,
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      status: p.status,
      isAutomatic: p.isAutomatic,
      targets: {
        productIds: targets
          .filter((t) => t.promotionId === p.id && t.productId)
          .map((t) => t.productId!),
        categoryIds: targets
          .filter((t) => t.promotionId === p.id && t.categoryId)
          .map((t) => t.categoryId!),
      },
      coupons:
        coupon && couponOpen && coupon.promotionId === p.id
          ? [{ id: coupon.id, code: coupon.code, status: coupon.status }]
          : [],
    }));
}
