// Custom box builder public API (backlog S4.3). Framework-free: safe for client code.
import { z } from 'zod';
import { LOCALES, type Locale } from './locales';
import type { PublicImage, PublicMoney } from './catalog-public';

/** Same upper bound as `packaging_options_capacity_slots_ck`: a box never holds more pieces. */
export const MAX_BOX_SLOTS = 100;
/** Gift message limit (ADR-019), counted in code points. */
export const MAX_GIFT_MESSAGE = 200;
/** Raw input cap: longer text is malformed (422); 201..1000 is a business error. */
const MAX_GIFT_MESSAGE_RAW = 1000;
/** Range of a single line quantity accepted by business rules; wider integers are malformed. */
const RAW_QUANTITY = 1_000_000;

export const packagingQuery = z.looseObject({ locale: z.enum(LOCALES).default('az') });

export const validateBody = z.strictObject({
  packagingId: z.uuid(),
  items: z
    .array(
      z.strictObject({
        variantId: z.uuid(),
        quantity: z.int().min(-RAW_QUANTITY).max(RAW_QUANTITY),
      }),
    )
    .max(MAX_BOX_SLOTS),
  giftMessage: z.string().max(MAX_GIFT_MESSAGE_RAW).optional(),
});
export type ValidateBody = z.output<typeof validateBody>;

export const BUILDER_ERROR_CODES = [
  'packaging-unknown',
  'packaging-inactive',
  'packaging-out-of-stock',
  'no-items',
  'unknown-variant',
  'unpublished',
  'age-restricted',
  'not-box-eligible',
  'out-of-stock',
  'insufficient-stock',
  'quantity-out-of-range',
  'duplicate-variant',
  'over-capacity',
  'message-too-long',
  'message-invalid-characters',
] as const;
export type BuilderErrorCode = (typeof BUILDER_ERROR_CODES)[number];

/** One business-rule failure; `path` is a JSON pointer into the request body. */
export interface BuilderError {
  readonly path: string;
  readonly code: BuilderErrorCode;
  /** `insufficient-stock` / `out-of-stock`: units available now. */
  readonly available?: number;
  /** `over-capacity`: slots the packaging holds and slots the items need. */
  readonly capacity?: number;
  readonly used?: number;
  /** `quantity-out-of-range`: allowed bounds. */
  readonly min?: number;
  readonly max?: number;
  /** `message-too-long`: the limit. */
  readonly limit?: number;
}

export interface BuilderPrice {
  readonly packaging: number;
  readonly items: number;
  readonly total: number;
}

export interface BuilderValidation {
  readonly valid: boolean;
  /** Integer qepik computed on the server from catalog prices; resolvable lines only. */
  readonly priceMinor: BuilderPrice;
  readonly errors: readonly BuilderError[];
}

export interface BuilderPackaging {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly price: PublicMoney;
  readonly capacitySlots: number;
  readonly image: PublicImage | null;
  readonly images: readonly PublicImage[];
  readonly available: boolean;
  readonly availableUnits: number;
  readonly contentLocale: Locale;
}

export interface BuilderPackagingList {
  readonly items: readonly BuilderPackaging[];
}
