// Curated gift boxes admin contract (backlog S4.2). Framework-free: safe to import from client code.
import { z } from 'zod';
import { nonEmptyPatch } from '@/contracts/catalog-admin-common';
import {
  productListQuery,
  productTranslationCreate,
  productTranslationPatch,
  type ProductDto,
  type ProductListItemDto,
} from '@/contracts/catalog-products';

const MONEY_MAX = 1_000_000_000_000;
const money = z.int().min(0).max(MONEY_MAX);

/** Same rule as the product variant SKU. */
const sku = z
  .string()
  .max(120)
  .transform((v) => v.trim())
  .pipe(z.string().regex(/^[A-Za-z0-9._-]{2,40}$/));

const uniqueIds = (max: number) =>
  z
    .array(z.uuid())
    .max(max)
    .refine((v) => new Set(v).size === v.length, { message: 'duplicate_ids' });

export const MAX_GIFT_BOX_COMPONENTS = 50;

export const giftBoxComponentInput = z.strictObject({
  variantId: z.uuid(),
  quantity: z.int().min(1).max(100),
});
export type GiftBoxComponentInput = z.infer<typeof giftBoxComponentInput>;

/** A variant may appear once; the quantity says how many of it the box holds. */
const components = z
  .array(giftBoxComponentInput)
  .max(MAX_GIFT_BOX_COMPONENTS)
  .refine((v) => new Set(v.map((c) => c.variantId)).size === v.length, {
    message: 'duplicate_component',
  });

export const giftBoxCreateBody = z.strictObject({
  sku,
  priceMinor: money,
  compareAtMinor: money.nullable().optional(),
  packagingOptionId: z.uuid(),
  /** May be empty while the box is a draft; publishing needs at least one. */
  components: components.optional(),
  translations: z.strictObject({
    az: productTranslationCreate,
    en: productTranslationCreate.nullable().optional(),
  }),
  brandId: z.uuid().nullable().optional(),
  categoryIds: uniqueIds(20).optional(),
  primaryCategoryId: z.uuid().nullable().optional(),
  featured: z.boolean().optional(),
  /** Ordered media ids (position = index). */
  media: uniqueIds(30).optional(),
});
export type GiftBoxCreateBody = z.infer<typeof giftBoxCreateBody>;

/** JSON Merge Patch; `components`, `categoryIds`, `media` replace the whole set. */
export const giftBoxPatchBody = z
  .strictObject({
    sku: sku.optional(),
    priceMinor: money.optional(),
    compareAtMinor: money.nullable().optional(),
    packagingOptionId: z.uuid().optional(),
    components: components.optional(),
    translations: z
      .strictObject({
        az: productTranslationPatch.optional(),
        en: productTranslationPatch.nullable().optional(),
      })
      .refine(nonEmptyPatch, { message: 'empty_patch' })
      .optional(),
    brandId: z.uuid().nullable().optional(),
    categoryIds: uniqueIds(20).optional(),
    primaryCategoryId: z.uuid().nullable().optional(),
    featured: z.boolean().optional(),
    media: uniqueIds(30).optional(),
  })
  .refine(nonEmptyPatch, { message: 'empty_patch' });
export type GiftBoxPatchBody = z.infer<typeof giftBoxPatchBody>;

/** Same filters and keyset pagination as the product list; the kind is always `gift_box`. */
export const giftBoxListQuery = productListQuery.omit({ kind: true });
export type GiftBoxListQuery = z.output<typeof giftBoxListQuery>;

export interface GiftBoxComponentDto {
  readonly id: string;
  readonly variantId: string;
  readonly productId: string;
  readonly sku: string;
  /** az name of the component product. */
  readonly name: string | null;
  readonly productStatus: string;
  readonly quantity: number;
  /** Stock available for this variant (0 when it has no stock row). */
  readonly available: number;
}

export interface GiftBoxPackagingDto {
  readonly id: string;
  readonly sku: string;
  readonly status: string;
  readonly name: string | null;
  readonly available: number;
}

export interface GiftBoxCompositionDto {
  readonly packaging: GiftBoxPackagingDto | null;
  readonly components: readonly GiftBoxComponentDto[];
}

/**
 * A gift box is a product of kind `gift_box` (`variants` holds the one variant with the box price)
 * plus its composition. `availableUnits` is computed, never stored: the minimum over
 * `floor(component available / quantity)` and the packaging available; null without a composition.
 */
export interface GiftBoxDto extends ProductDto {
  readonly composition: GiftBoxCompositionDto;
  readonly availableUnits: number | null;
}

export interface GiftBoxListItemDto extends ProductListItemDto {
  readonly componentCount: number;
  readonly availableUnits: number | null;
}
