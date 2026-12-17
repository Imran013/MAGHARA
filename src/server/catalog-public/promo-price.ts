import 'server-only';
import { inArray } from 'drizzle-orm';
import { productCategories } from '@/db/schema';
import type { PublicMoney } from '@/contracts/catalog-public';
import type { Db } from '../context';
import { evaluatePromotions, loadPromotionsForCart, type PromotionInput } from '../promotions';
import { azn } from './common';

/** Display price after the best automatic product/category promotion; null when none applies. */
export interface PromoPrice {
  readonly discountedPrice: PublicMoney;
  readonly promotionLabel: string;
}

export interface PromoPricer {
  /** Price of one unit of `productId` at `unitMinor`, or null when no promotion applies. */
  priceOf(productId: string, unitMinor: number): PromoPrice | null;
}

const NONE: PromoPricer = { priceOf: () => null };

/**
 * One batched promotion load (and one category lookup) per request, never per product.
 * Only automatic product/category promotions are shown on listings: order-level, free-delivery
 * and coupon promotions are filtered out. Each probe is a single line with quantity 1.
 */
export async function loadPromoPricer(
  db: Db,
  productIds: readonly string[],
  now: Date = new Date(),
): Promise<PromoPricer> {
  if (productIds.length === 0) return NONE;
  const all = await loadPromotionsForCart(db, { now, code: null, customerId: null });
  const promotions: PromotionInput[] = all
    .filter((p) => p.isAutomatic && (p.kind === 'product_percent' || p.kind === 'product_fixed'))
    .map((p) => ({ ...p, minOrderMinor: 0, coupons: [] }));
  if (promotions.length === 0) return NONE;

  const catRows = await db
    .select({ productId: productCategories.productId, categoryId: productCategories.categoryId })
    .from(productCategories)
    .where(inArray(productCategories.productId, [...productIds]));
  const cats = new Map<string, string[]>();
  for (const r of catRows) cats.set(r.productId, [...(cats.get(r.productId) ?? []), r.categoryId]);

  return {
    priceOf(productId, unitMinor) {
      if (unitMinor <= 0) return null;
      const res = evaluatePromotions({
        lines: [
          {
            productId,
            categoryIds: cats.get(productId) ?? [],
            unitPriceMinor: unitMinor,
            quantity: 1,
          },
        ],
        deliveryMinor: 0,
        now,
        promotions,
      });
      const off = res.lineDiscountMinor[0] ?? 0;
      if (!res.applied || off <= 0) return null;
      return {
        discountedPrice: azn(Math.max(0, unitMinor - off)),
        promotionLabel: res.applied.nameSnapshot,
      };
    },
  };
}
