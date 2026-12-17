import 'server-only';
import { eq, inArray } from 'drizzle-orm';
import { carts, coupons, productCategories } from '@/db/schema';
import type { Db } from '../context';
import type { loadCartView, VariantRow } from '../cart';
import { evaluatePromotions, loadPromotionsForCart, type PromotionLine } from '../promotions';

/**
 * Server-side promotion pricing at placement (money-affecting): the delivery fee is the real quote,
 * so a free-delivery promotion discounts it here. Mirrors the cart pricing line mapping, so the
 * line shares equal the ones the buyer saw.
 */
type PricedCart = Awaited<ReturnType<typeof loadCartView>>;

export async function priceOrderPromotions(
  tx: Db,
  input: {
    cartId: string;
    view: PricedCart;
    variants: Map<string, VariantRow>;
    deliveryMinor: number;
    customerId: string | null;
    now: Date;
  },
) {
  const { view, variants } = input;
  const [cartRow] = await tx
    .select({ code: coupons.code })
    .from(carts)
    .leftJoin(coupons, eq(coupons.id, carts.couponId))
    .where(eq(carts.id, input.cartId));
  const code = cartRow?.code ?? null;
  const productOf = (l: PricedCart['lines'][number]) =>
    (l.variantId ? variants.get(l.variantId)?.productId : undefined) ?? l.packagingId ?? l.id;
  const productIds = [...new Set(view.lines.map(productOf))];
  const categoryRows =
    productIds.length === 0
      ? []
      : await tx
          .select()
          .from(productCategories)
          .where(inArray(productCategories.productId, productIds));
  const lines: PromotionLine[] = view.lines.map((l) => ({
    productId: productOf(l),
    categoryIds: categoryRows.filter((c) => c.productId === productOf(l)).map((c) => c.categoryId),
    unitPriceMinor: l.unitPrice?.amountMinor ?? 0,
    quantity: l.quantity,
  }));
  const promotions = await loadPromotionsForCart(tx, {
    now: input.now,
    code,
    customerId: input.customerId,
  });
  return evaluatePromotions({
    lines,
    deliveryMinor: input.deliveryMinor,
    now: input.now,
    promotions,
    ...(code ? { enteredCoupon: code } : {}),
  });
}
