// Packaging options admin contract (backlog S4.1). Framework-free: safe to import from client code.
import { z } from 'zod';
import { nonEmptyPatch, zLine, zMultiline } from '@/contracts/catalog-admin-common';
import { searchTerm } from '@/contracts/staff-admin';

export const PACKAGING_STATUSES = ['draft', 'active', 'archived'] as const;
export type PackagingStatus = (typeof PACKAGING_STATUSES)[number];

const MONEY_MAX = 1_000_000_000_000;

/** Same rule as the DB check `packaging_options_sku_ck`. */
const sku = z
  .string()
  .trim()
  .pipe(z.string().regex(/^[A-Za-z0-9._-]{2,40}$/));
const capacitySlots = z.int().min(1).max(100);
const priceMinor = z.int().min(0).max(MONEY_MAX);
const position = z.int().min(0).max(100_000);
const mediaIds = z
  .array(z.uuid())
  .max(10)
  .refine((v) => new Set(v).size === v.length, { message: 'duplicate' });

const translationFields = {
  name: zLine(120),
  description: zMultiline(1000).nullable().optional(),
};
export const packagingTranslationCreate = z.strictObject(translationFields);
/** Patch of one locale: absent = unchanged, `null` clears the description. A new locale needs `name`. */
export const packagingTranslationPatch = z
  .strictObject({ ...translationFields, name: translationFields.name.optional() })
  .refine(nonEmptyPatch, { message: 'empty_patch' });

export const packagingCreateBody = z.strictObject({
  sku,
  capacitySlots,
  priceMinor,
  status: z.enum(PACKAGING_STATUSES).optional(),
  builderVisible: z.boolean().optional(),
  position: position.optional(),
  primaryMediaId: z.uuid().nullable().optional(),
  mediaIds: mediaIds.optional(),
  translations: z.strictObject({
    az: packagingTranslationCreate,
    en: packagingTranslationCreate.nullable().optional(),
  }),
});
export type PackagingCreateBody = z.infer<typeof packagingCreateBody>;

/** JSON Merge Patch. `translations.en: null` removes the English translation; `mediaIds` replaces the set. */
export const packagingPatchBody = z
  .strictObject({
    sku: sku.optional(),
    capacitySlots: capacitySlots.optional(),
    priceMinor: priceMinor.optional(),
    status: z.enum(PACKAGING_STATUSES).optional(),
    builderVisible: z.boolean().optional(),
    position: position.optional(),
    primaryMediaId: z.uuid().nullable().optional(),
    mediaIds: mediaIds.optional(),
    translations: z
      .strictObject({
        az: packagingTranslationPatch.optional(),
        en: packagingTranslationPatch.nullable().optional(),
      })
      .refine(nonEmptyPatch, { message: 'empty_patch' })
      .optional(),
  })
  .refine(nonEmptyPatch, { message: 'empty_patch' });
export type PackagingPatchBody = z.infer<typeof packagingPatchBody>;

export const packagingListQuery = z.strictObject({
  q: searchTerm.optional(),
  status: z.enum(PACKAGING_STATUSES).optional(),
});
export type PackagingListQuery = z.infer<typeof packagingListQuery>;

export interface PackagingTranslationDto {
  readonly name: string;
  readonly description: string | null;
}

export interface PackagingStockDto {
  /** `inventory_items.id`: the target of `POST /admin/inventory/{itemId}/adjustments`. */
  readonly itemId: string;
  readonly onHand: number;
  readonly reserved: number;
  readonly available: number;
}

export interface PackagingDto {
  readonly id: string;
  readonly sku: string;
  readonly capacitySlots: number;
  readonly priceMinor: number;
  readonly status: PackagingStatus;
  readonly builderVisible: boolean;
  readonly position: number;
  readonly primaryMediaId: string | null;
  readonly mediaIds: readonly string[];
  readonly translations: {
    readonly az: PackagingTranslationDto | null;
    readonly en: PackagingTranslationDto | null;
  };
  readonly stock: PackagingStockDto | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}
