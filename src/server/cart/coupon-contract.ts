import 'server-only';
import { z } from 'zod';

/** `PUT /api/v1/cart/coupon`. Length is bounded here; the format is checked by the normaliser. */
export const cartCouponBody = z.strictObject({ code: z.string().min(1).max(64) });
export type CartCouponBody = z.output<typeof cartCouponBody>;
