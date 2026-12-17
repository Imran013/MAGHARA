import 'server-only';
import { eq, inArray } from 'drizzle-orm';
import { carts, coupons, productCategories } from '@/db/schema';
import type { DeliveryQuotePricedMethod } from '@/contracts/delivery';
import { azn } from '../catalog-public';
import type { Db } from '../context';
import {
  findCart,
  loadVariants,
  type CartActor,
  type loadCartView,
  type VariantRow,
} from '../cart';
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

/**
 * Prices each quoted method with the cart's promotion at that method's real fee, through the same
 * `priceOrderPromotions` placement uses, so the quoted `total` equals the placed order total.
 * Read-only: nothing is reserved. Without a cart the figures carry no discount.
 */
export async function priceQuoteMethods(
  db: Db,
  input: {
    actor: CartActor;
    view: PricedCart;
    methods: readonly Omit<DeliveryQuotePricedMethod, 'deliveryDiscount' | 'discount' | 'total'>[];
    now: Date;
  },
): Promise<DeliveryQuotePricedMethod[]> {
  const { view, now } = input;
  const subtotal = view.subtotal.amountMinor;
  const cartId = view.lines.length === 0 ? null : await findCart(db, input.actor, now);
  const variants =
    cartId === null
      ? new Map<string, VariantRow>()
      : await loadVariants(db, [
          ...new Set(
            view.lines.flatMap((l) => [
              ...(l.variantId ? [l.variantId] : []),
              ...l.items.map((i) => i.variantId),
            ]),
          ),
        ]);
  const out: DeliveryQuotePricedMethod[] = [];
  // Sequential: `db` may be a transaction.
  for (const method of input.methods) {
    const priced =
      cartId === null
        ? null
        : await priceOrderPromotions(db, {
            cartId,
            view,
            variants,
            deliveryMinor: method.price.amountMinor,
            customerId: input.actor.kind === 'customer' ? input.actor.customerId : null,
            now,
          });
    const discount = priced?.orderDiscountMinor ?? 0;
    const deliveryDiscount = priced?.deliveryDiscountMinor ?? 0;
    out.push({
      ...method,
      deliveryDiscount: azn(deliveryDiscount),
      discount: azn(discount),
      total: azn(subtotal - discount + method.price.amountMinor - deliveryDiscount),
    });
  }
  return out;
}
