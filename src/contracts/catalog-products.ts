// Products and variants (plan docs/architecture/m2-catalog-admin-plan.md section 3.6).
// Framework-free: safe to import from client code.
import { z } from 'zod';
import {
  nonEmptyPatch,
  zCatalogSlug,
  zLine,
  zMultiline,
  type TranslationsDto,
} from './catalog-admin-common';
import type { AttributeType } from './catalog-attributes';
import { MAX_ADMIN_PAGE, searchTerm } from './staff-admin';

export const PRODUCT_KINDS = ['standard', 'gift_box'] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];
export const PRODUCT_STATUSES = ['draft', 'published', 'archived'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export const VARIANT_STATUSES = ['active', 'inactive'] as const;
export type VariantStatus = (typeof VARIANT_STATUSES)[number];

/** `money_minor` domain: whole qepik, 0 .. 10^12. */
const MONEY_MAX = 1_000_000_000_000;
const money = z.int().min(0).max(MONEY_MAX);

export const productParams = z.strictObject({ id: z.uuid() });
export const variantParams = z.strictObject({ id: z.uuid(), variantId: z.uuid() });

// ---- Translations ----------------------------------------------------------------------------

const translationFields = {
  name: zLine(160),
  slug: zCatalogSlug.optional(),
  description: zMultiline(10000).nullable().optional(),
  seoTitle: zLine(70).nullable().optional(),
  seoDescription: zLine(200).nullable().optional(),
};

export const productTranslationCreate = z.strictObject(translationFields);

/** Patch of one locale: absent = unchanged, `null` clears an optional field. A new locale needs `name`. */
export const productTranslationPatch = z
  .strictObject({ ...translationFields, name: translationFields.name.optional() })
  .refine(nonEmptyPatch, { message: 'empty_patch' });

// ---- Attribute values ------------------------------------------------------------------------

/** One attribute's product-level value; the shape must match the attribute type (checked server-side). */
export const attributeValueInput = z.union([
  z.strictObject({ optionIds: z.array(z.uuid()).min(1).max(50) }),
  z.strictObject({ number: z.number().finite().min(-1e12).max(1e12) }),
  z.strictObject({ boolean: z.boolean() }),
  z.strictObject({
    text: z.strictObject({ az: zLine(500), en: zLine(500).nullable().optional() }),
  }),
]);
export type AttributeValueInput = z.infer<typeof attributeValueInput>;

/** Replace-set per key: a key replaces that attribute's values, `null` removes them, absent keys stay. */
export const attributeValuesInput = z
  .record(z.uuid(), attributeValueInput.nullable())
  .refine((v) => Object.keys(v).length <= 100, { message: 'too_many' });
export type AttributeValuesInput = z.infer<typeof attributeValuesInput>;

const uniqueIds = (max: number) =>
  z
    .array(z.uuid())
    .max(max)
    .refine((v) => new Set(v).size === v.length, { message: 'duplicate_ids' });

// ---- Product bodies --------------------------------------------------------------------------

export const productCreateBody = z.strictObject({
  kind: z.enum(PRODUCT_KINDS).optional(),
  translations: z.strictObject({
    az: productTranslationCreate,
    en: productTranslationCreate.nullable().optional(),
  }),
  brandId: z.uuid().nullable().optional(),
  categoryIds: uniqueIds(20).optional(),
  primaryCategoryId: z.uuid().nullable().optional(),
  boxEligible: z.boolean().optional(),
  soldSeparately: z.boolean().optional(),
  featured: z.boolean().optional(),
  /** Ordered media ids (position = index). */
  media: uniqueIds(30).optional(),
  attributeValues: attributeValuesInput.optional(),
});
export type ProductCreateBody = z.infer<typeof productCreateBody>;

/** JSON Merge Patch; `categoryIds`, `media` replace the whole set; `attributeValues` replaces per key. */
export const productPatchBody = z
  .strictObject({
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
    boxEligible: z.boolean().optional(),
    soldSeparately: z.boolean().optional(),
    featured: z.boolean().optional(),
    media: uniqueIds(30).optional(),
    attributeValues: attributeValuesInput.optional(),
  })
  .refine(nonEmptyPatch, { message: 'empty_patch' });
export type ProductPatchBody = z.infer<typeof productPatchBody>;

// ---- Variant bodies --------------------------------------------------------------------------

const sku = z
  .string()
  .max(120)
  .transform((v) => v.trim())
  .pipe(z.string().regex(/^[A-Za-z0-9._-]{2,40}$/));

/** Variant-axis values: attribute id -> option id (axis attributes are single-select). */
const axisValues = z
  .record(z.uuid(), z.uuid())
  .refine((v) => Object.keys(v).length <= 10, { message: 'too_many' });

export const variantCreateBody = z.strictObject({
  sku,
  priceMinor: money,
  compareAtMinor: money.nullable().optional(),
  weightG: z.int().min(0).max(100_000).nullable().optional(),
  position: z.int().min(0).max(100_000).optional(),
  status: z.enum(VARIANT_STATUSES).optional(),
  axisValues: axisValues.optional(),
});
export type VariantCreateBody = z.infer<typeof variantCreateBody>;

export const variantPatchBody = z
  .strictObject({
    sku: sku.optional(),
    priceMinor: money.optional(),
    compareAtMinor: money.nullable().optional(),
    weightG: z.int().min(0).max(100_000).nullable().optional(),
    position: z.int().min(0).max(100_000).optional(),
    status: z.enum(VARIANT_STATUSES).optional(),
    /** Replace-set per key; `null` removes the axis value. */
    axisValues: z
      .record(z.uuid(), z.uuid().nullable())
      .refine((v) => Object.keys(v).length <= 10, { message: 'too_many' })
      .optional(),
  })
  .refine(nonEmptyPatch, { message: 'empty_patch' });
export type VariantPatchBody = z.infer<typeof variantPatchBody>;

// ---- List query ------------------------------------------------------------------------------

const limit = z
  .string()
  .regex(/^\d{1,3}$/)
  .transform(Number)
  .pipe(z.int().min(1).max(MAX_ADMIN_PAGE))
  .optional();

export const PRODUCT_SORTS = ['-updatedAt', 'name'] as const;

export const productListQuery = z.strictObject({
  limit,
  cursor: z.string().min(1).max(512).optional(),
  status: z.enum(PRODUCT_STATUSES).optional(),
  kind: z.enum(PRODUCT_KINDS).optional(),
  categoryId: z.uuid().optional(),
  brandId: z.uuid().optional(),
  q: searchTerm.optional(),
  missingEn: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  sort: z.enum(PRODUCT_SORTS).optional(),
});
export type ProductListQuery = z.output<typeof productListQuery>;

// ---- DTOs ------------------------------------------------------------------------------------

export interface VariantInventoryDto {
  readonly itemId: string;
  readonly onHand: number;
  readonly reserved: number;
  readonly available: number;
}

export interface VariantDto {
  readonly id: string;
  readonly productId: string;
  readonly sku: string;
  readonly priceMinor: number;
  readonly compareAtMinor: number | null;
  readonly weightG: number | null;
  readonly position: number;
  readonly status: VariantStatus;
  /** attribute id -> option id */
  readonly axisValues: Readonly<Record<string, string>>;
  /** Null for variants without a stock row (gift boxes). */
  readonly inventory: VariantInventoryDto | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ProductAttributeValueDto {
  readonly attributeId: string;
  readonly type: AttributeType;
  readonly optionIds: readonly string[];
  readonly number: number | null;
  readonly boolean: boolean | null;
  readonly text: { readonly az: string; readonly en: string | null } | null;
}

export interface ProductMediaDto {
  readonly mediaId: string;
  readonly position: number;
}

export interface ProductDto {
  readonly id: string;
  readonly kind: ProductKind;
  readonly status: ProductStatus;
  readonly primaryCategoryId: string | null;
  readonly categoryIds: readonly string[];
  readonly brandId: string | null;
  readonly boxEligible: boolean;
  readonly soldSeparately: boolean;
  readonly featured: boolean;
  readonly publishedAt: string | null;
  readonly priceFromMinor: number | null;
  readonly priceToMinor: number | null;
  readonly translations: TranslationsDto;
  readonly media: readonly ProductMediaDto[];
  readonly attributeValues: readonly ProductAttributeValueDto[];
  readonly variants: readonly VariantDto[];
  /** Computed from the categories (view `product_age_effective_v`). */
  readonly effective: { readonly isRestricted: boolean; readonly salesEnabled: boolean };
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ProductListItemDto {
  readonly id: string;
  readonly kind: ProductKind;
  readonly status: ProductStatus;
  /** az name, else en. */
  readonly name: string | null;
  readonly slug: string | null;
  readonly hasEn: boolean;
  readonly brandId: string | null;
  readonly primaryCategoryId: string | null;
  readonly priceFromMinor: number | null;
  readonly priceToMinor: number | null;
  readonly variantCount: number;
  readonly version: number;
  readonly updatedAt: string;
}
