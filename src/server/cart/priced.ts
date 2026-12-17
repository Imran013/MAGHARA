import 'server-only';
import type { Cart, CartLine } from '@/contracts/cart';
import type { PublicMoney } from '@/contracts/catalog-public';

/** Cart line plus its share of the applied promotion (all minor units, AZN qepik). */
export type PricedCartLine = CartLine & {
  readonly discountMinor: number;
  /** `lineTotal` minus `discountMinor`; null when the line has no price. */
  readonly discountedTotalMinor: number | null;
  readonly savingsMinor: number;
};

export interface CartPromotion {
  readonly name: string;
  /** The coupon code when a coupon won; null for an automatic promotion. */
  readonly code: string | null;
  readonly source: 'automatic' | 'coupon';
}

/** The cart view with Q-11 promotion pricing. Additive over the `Cart` contract. */
export type PricedCart = Omit<Cart, 'lines'> & {
  readonly lines: readonly PricedCartLine[];
  readonly promotion: CartPromotion | null;
  readonly discountMinor: number;
  readonly deliveryDiscountMinor: number;
  readonly savingsMinor: number;
  readonly discountedSubtotal: PublicMoney;
};
