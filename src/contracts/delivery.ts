// Delivery contracts (backlog S5.2). Framework-free: safe to import from client code.
import { z } from 'zod';
import { nonEmptyPatch, zLine, zMultiline } from './catalog-admin-common';
import type { PublicMoney } from './catalog-public';
import { LOCALES } from './locales';

export const DELIVERY_STATUSES = ['active', 'inactive'] as const;
export const DELIVERY_METHOD_TYPES = ['courier', 'pickup'] as const;
const MONEY_MAX = 1_000_000_000_000;
export const MAX_ZONE_AREAS = 200;

const status = z.enum(DELIVERY_STATUSES);
const position = z.int().min(0).max(100_000);
const money = z.int().min(0).max(MONEY_MAX);
const city = zLine(80);
const district = zLine(80);

// ---- Quote ------------------------------------------------------------------------------------

/** Azerbaijani number: +994 and nine digits; spaces, dashes, dots and parentheses are removed. */
export const azPhone = z
  .string()
  .max(40)
  .transform((v) => v.replace(/[\s\-().]/g, ''))
  .pipe(z.string().regex(/^\+994[1-9][0-9]{8}$/));

export const deliveryQuoteQuery = z.strictObject({ locale: z.enum(LOCALES).default('az') });
export const deliveryQuoteBody = z.strictObject({
  address: z.strictObject({
    city,
    district: district.optional(),
    streetLine: zLine(200).optional(),
    building: zLine(40).optional(),
    apartment: zLine(40).optional(),
    notes: zMultiline(300).optional(),
  }),
  phone: azPhone.optional(),
});
export type DeliveryQuoteBody = z.output<typeof deliveryQuoteBody>;

export interface DeliveryQuoteMethod {
  readonly methodId: string;
  readonly code: string;
  readonly type: (typeof DELIVERY_METHOD_TYPES)[number];
  readonly name: string;
  readonly description: string | null;
  readonly leadTime: string | null;
  /** Zero when the cart subtotal reaches the free-over threshold. */
  readonly price: PublicMoney;
  readonly freeOver: PublicMoney | null;
  readonly pickupPoints: readonly {
    readonly id: string;
    readonly name: string;
    readonly address: string | null;
    readonly hours: string | null;
  }[];
}

/**
 * A method priced with the cart's promotion at that method's real fee. `total` is what placement
 * charges for the same inputs: `subtotal - discount + price - deliveryDiscount`.
 */
export interface DeliveryQuotePricedMethod extends DeliveryQuoteMethod {
  /** Waived part of `price` (free-delivery promotion). */
  readonly deliveryDiscount: PublicMoney;
  /** Order discount (line shares summed) for this method. */
  readonly discount: PublicMoney;
  readonly total: PublicMoney;
}

export interface DeliveryQuote {
  readonly subtotal: PublicMoney;
  readonly methods: readonly DeliveryQuotePricedMethod[];
}

// ---- Admin ------------------------------------------------------------------------------------

const areas = z
  .array(z.strictObject({ city, district: district.nullable().optional() }))
  .max(MAX_ZONE_AREAS);
const zoneText = z.strictObject({ name: zLine(120) });

export const zoneCreateBody = z.strictObject({
  translations: z.strictObject({ az: zoneText, en: zoneText.nullable().optional() }),
  areas,
  status: status.optional(),
  position: position.optional(),
});
/** `areas` and each sent translation replace the stored value; `translations.en: null` removes it. */
export const zonePatchBody = z
  .strictObject({
    translations: z.strictObject({ az: zoneText.optional(), en: zoneText.nullable().optional() }),
    areas,
    status,
    position,
  })
  .partial()
  .refine(nonEmptyPatch, { message: 'empty_patch' });

const methodText = z.strictObject({
  name: zLine(120),
  description: zMultiline(1000).nullable().optional(),
  leadTime: zLine(120).nullable().optional(),
});
const methodCode = z
  .string()
  .max(160)
  .trim()
  .pipe(z.string().regex(/^[A-Za-z0-9_-]{1,40}$/));

export const methodCreateBody = z.strictObject({
  code: methodCode,
  type: z.enum(DELIVERY_METHOD_TYPES),
  translations: z.strictObject({ az: methodText, en: methodText.nullable().optional() }),
  status: status.optional(),
  position: position.optional(),
});
/** `type` is immutable. */
export const methodPatchBody = z
  .strictObject({
    code: methodCode,
    translations: z.strictObject({
      az: methodText.optional(),
      en: methodText.nullable().optional(),
    }),
    status,
    position,
  })
  .partial()
  .refine(nonEmptyPatch, { message: 'empty_patch' });

export const rateCreateBody = z.strictObject({
  methodId: z.uuid(),
  zoneId: z.uuid(),
  priceMinor: money,
  freeOverMinor: money.nullable().optional(),
});
export const ratePatchBody = z
  .strictObject({ priceMinor: money, freeOverMinor: money.nullable() })
  .partial()
  .refine(nonEmptyPatch, { message: 'empty_patch' });

const pointAz = z.strictObject({ name: zLine(120), address: zLine(300), hours: zLine(200) });
const pointEn = z.strictObject({
  name: zLine(120),
  address: zLine(300).nullable().optional(),
  hours: zLine(200).nullable().optional(),
});

export const pickupPointCreateBody = z.strictObject({
  methodId: z.uuid(),
  translations: z.strictObject({ az: pointAz, en: pointEn.nullable().optional() }),
  status: status.optional(),
  position: position.optional(),
});
export const pickupPointPatchBody = z
  .strictObject({
    translations: z.strictObject({ az: pointAz.optional(), en: pointEn.nullable().optional() }),
    status,
    position,
  })
  .partial()
  .refine(nonEmptyPatch, { message: 'empty_patch' });

export type ZoneCreateBody = z.output<typeof zoneCreateBody>;
export type ZonePatchBody = z.output<typeof zonePatchBody>;
export type MethodCreateBody = z.output<typeof methodCreateBody>;
export type MethodPatchBody = z.output<typeof methodPatchBody>;
export type RateCreateBody = z.output<typeof rateCreateBody>;
export type RatePatchBody = z.output<typeof ratePatchBody>;
export type PickupPointCreateBody = z.output<typeof pickupPointCreateBody>;
export type PickupPointPatchBody = z.output<typeof pickupPointPatchBody>;
