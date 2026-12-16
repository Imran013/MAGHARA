// Cart API contracts (backlog S5.1). Framework-free: safe to import from client code.
// No money, stock or status field exists in any request (SEC-63): strict objects answer 422.
import { z } from 'zod';
import { zMultiline } from './catalog-admin-common';
import type { PublicMoney } from './catalog-public';
import { LOCALES } from './locales';

/** Hard ceiling of `cart_lines_quantity_ck`; the `cart.max_qty_per_line` setting is stricter. */
export const MAX_CART_QUANTITY = 100;
const MAX_BOX_ITEMS = 100;

const quantity = z.int().min(1).max(MAX_CART_QUANTITY);
const giftMessage = zMultiline(200);

export const cartQuery = z.strictObject({ locale: z.enum(LOCALES).default('az') });
export const cartLineParams = z.strictObject({ lineId: z.uuid() });

const variantLine = z.strictObject({
  type: z.literal('variant').optional(),
  /** A standard product variant or the single variant of a gift box. */
  variantId: z.uuid(),
  quantity,
  giftMessage: giftMessage.optional(),
});

const customBoxLine = z.strictObject({
  type: z.literal('custom_box'),
  packagingId: z.uuid(),
  items: z
    .array(z.strictObject({ variantId: z.uuid(), quantity }))
    .min(1)
    .max(MAX_BOX_ITEMS),
  quantity: quantity.default(1),
  giftMessage: giftMessage.optional(),
});

export const cartLineCreateBody = z.union([variantLine, customBoxLine]);
export type CartLineCreateBody = z.output<typeof cartLineCreateBody>;

export const cartLinePatchBody = z
  .strictObject({
    quantity: quantity.optional(),
    /** `null` (or an empty string) removes the message. */
    giftMessage: giftMessage.nullable().optional(),
  })
  .refine((v) => v.quantity !== undefined || v.giftMessage !== undefined, {
    message: 'empty_patch',
  });
export type CartLinePatchBody = z.output<typeof cartLinePatchBody>;

export interface CartIssue {
  /** `unavailable`, `out-of-stock`, `insufficient-stock`, `quantity-over-limit` or a builder code. */
  readonly code: string;
  readonly available?: number;
  readonly max?: number;
  /** Custom box: the child variant the issue is about. */
  readonly variantId?: string;
}

export interface CartBoxItem {
  readonly variantId: string;
  readonly quantity: number;
  readonly name: string | null;
  readonly unitPrice: PublicMoney | null;
}

export interface CartLine {
  readonly id: string;
  readonly type: 'variant' | 'gift_box' | 'custom_box';
  readonly variantId: string | null;
  readonly packagingId: string | null;
  readonly quantity: number;
  readonly giftMessage: string | null;
  /** `name`, `sku`, `slug` and prices are `null` when the item is no longer offered. */
  readonly name: string | null;
  readonly sku: string | null;
  readonly slug: string | null;
  readonly unitPrice: PublicMoney | null;
  readonly lineTotal: PublicMoney | null;
  readonly ageRestricted: boolean;
  /** Custom box children; empty for other types. */
  readonly items: readonly CartBoxItem[];
  readonly issues: readonly CartIssue[];
}

export interface Cart {
  readonly lines: readonly CartLine[];
  /** Sum of the lines that have no issue. */
  readonly subtotal: PublicMoney;
  readonly itemCount: number;
  readonly hasIssues: boolean;
  readonly limits: { readonly maxLines: number; readonly maxQuantityPerLine: number };
}
