// Checkout contracts (backlog S5.3-S5.6). Framework-free: safe to import from client code.
// The only amount a client sends is `expectedTotalMinor`, used for comparison only (SEC-63/64).
import { z } from 'zod';
import { zLine } from './catalog-admin-common';
import type { PublicMoney } from './catalog-public';
import { azPhone, deliveryQuoteBody } from './delivery';
import { LOCALES } from './locales';

/** Version of the 18+ statement the buyer confirms (ADR-022 §4). Bump when the text changes. */
export const AGE_ATTESTATION_VERSION = '2026-12-01';
const MAX_TOTAL_MINOR = 1_000_000_000_000;

export const checkoutOrderBody = z.strictObject({
  contact: z.strictObject({
    name: zLine(120),
    email: z.email().max(254),
    phone: azPhone,
  }),
  deliveryMethodId: z.uuid(),
  /** Required for a pickup method. */
  pickupPointId: z.uuid().optional(),
  /** `city` selects the delivery zone; `streetLine` is required for courier delivery. */
  address: deliveryQuoteBody.shape.address,
  /** The total the buyer saw; a different server total answers 409 `cart-changed`. */
  expectedTotalMinor: z.int().min(0).max(MAX_TOTAL_MINOR),
  termsAccepted: z.literal(true),
  locale: z.enum(LOCALES).default('az'),
  /** Required when the cart has an age-restricted line. */
  ageAttestation: z
    .strictObject({ confirmed: z.boolean(), version: z.string().max(40) })
    .optional(),
});
export type CheckoutOrderBody = z.output<typeof checkoutOrderBody>;

export interface PlacedOrder {
  readonly orderNumber: string;
  readonly total: PublicMoney;
  /** `null` when the provider could not be reached; the buyer retries the payment. */
  readonly paymentRedirectUrl: string | null;
}
