import type { Cart } from '@/contracts/cart';
import { call, type Result } from '@/lib/cart-ui/api';
import type { Locale } from '@/contracts/locales';

/** Priced additions to a cart line (mirrors `PricedCartLine`; kept client-side, no server import). */
interface LinePricing {
  discountMinor: number;
  discountedTotalMinor: number | null;
  savingsMinor: number;
}

/** The cart response is the priced view (additive); every pricing field may be absent. */
export type ViewCart = Omit<Cart, 'lines'> & {
  lines: readonly (Cart['lines'][number] & Partial<LinePricing>)[];
  promotion?: { name: string; code: string | null; source: 'automatic' | 'coupon' } | null;
  discountMinor?: number;
  deliveryDiscountMinor?: number;
  savingsMinor?: number;
};

export const putCoupon = (locale: Locale, code: string): Promise<Result<ViewCart>> =>
  call<ViewCart>('PUT', `/api/v1/cart/coupon?locale=${locale}`, { code });
export const deleteCoupon = (locale: Locale): Promise<Result<ViewCart>> =>
  call<ViewCart>('DELETE', `/api/v1/cart/coupon?locale=${locale}`);
