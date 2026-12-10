// Categories and brands (plan docs/architecture/m2-catalog-admin-plan.md sections 3.1 and 3.2).
// Framework-free: safe to import from client code.
import { z } from 'zod';
import {
  nonEmptyPatch,
  zCatalogSlug,
  zLine,
  zMultiline,
  zVersion,
  type TranslationsDto,
} from './catalog-admin-common';
import { searchTerm } from './staff-admin';

export const CATEGORY_STATUSES = ['draft', 'published'] as const;
export type CategoryStatus = (typeof CATEGORY_STATUSES)[number];

// ---- Categories ------------------------------------------------------------------------------

const translationFields = {
  name: zLine(120),
  slug: zCatalogSlug.optional(),
  description: zMultiline(2000).nullable().optional(),
  seoTitle: zLine(70).nullable().optional(),
  seoDescription: zLine(200).nullable().optional(),
};

/** Create: `name` is required, `slug` defaults to the slugified name. */
export const categoryTranslationCreate = z.strictObject(translationFields);

/** Patch of one locale: absent = unchanged, `null` clears an optional field. A new locale needs `name`. */
export const categoryTranslationPatch = z
  .strictObject({ ...translationFields, name: translationFields.name.optional() })
  .refine(nonEmptyPatch, { message: 'empty_patch' });

export const categoryCreateBody = z.strictObject({
  parentId: z.uuid().nullable().optional(),
  status: z.enum(CATEGORY_STATUSES).optional(),
  ageRestricted: z.boolean().optional(),
  restrictedSalesEnabled: z.boolean().optional(),
  translations: z.strictObject({
    az: categoryTranslationCreate,
    en: categoryTranslationCreate.nullable().optional(),
  }),
});
export type CategoryCreateBody = z.infer<typeof categoryCreateBody>;

/** JSON Merge Patch. `translations.en: null` removes the English translation. */
export const categoryPatchBody = z
  .strictObject({
    parentId: z.uuid().nullable().optional(),
    status: z.enum(CATEGORY_STATUSES).optional(),
    ageRestricted: z.boolean().optional(),
    restrictedSalesEnabled: z.boolean().optional(),
    translations: z
      .strictObject({
        az: categoryTranslationPatch.optional(),
        en: categoryTranslationPatch.nullable().optional(),
      })
      .refine(nonEmptyPatch, { message: 'empty_patch' })
      .optional(),
  })
  .refine(nonEmptyPatch, { message: 'empty_patch' });
export type CategoryPatchBody = z.infer<typeof categoryPatchBody>;

/** `PUT /admin/categories/order`: the complete, ordered list of one sibling group. */
export const categoryOrderBody = z.strictObject({
  parentId: z.uuid().nullable(),
  items: z
    .array(z.strictObject({ id: z.uuid(), version: zVersion }))
    .min(1)
    .max(500),
});
export type CategoryOrderBody = z.infer<typeof categoryOrderBody>;

export interface CategoryDto {
  readonly id: string;
  readonly parentId: string | null;
  readonly position: number;
  readonly status: CategoryStatus;
  readonly ageRestricted: boolean;
  readonly restrictedSalesEnabled: boolean;
  /** Computed up the tree (view `category_age_effective_v`). */
  readonly effective: { readonly isRestricted: boolean; readonly salesEnabled: boolean };
  readonly productCount: number;
  readonly translations: TranslationsDto;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CategoryOrderResult {
  readonly parentId: string | null;
  readonly items: readonly { id: string; position: number; version: number }[];
}

// ---- Brands ----------------------------------------------------------------------------------

export const brandCreateBody = z.strictObject({
  name: zLine(80),
  slug: zCatalogSlug.optional(),
});
export type BrandCreateBody = z.infer<typeof brandCreateBody>;

export const brandPatchBody = z
  .strictObject({ name: zLine(80).optional(), slug: zCatalogSlug.optional() })
  .refine(nonEmptyPatch, { message: 'empty_patch' });
export type BrandPatchBody = z.infer<typeof brandPatchBody>;

export const brandListQuery = z.strictObject({ q: searchTerm.optional() });
export type BrandListQuery = z.infer<typeof brandListQuery>;

export interface BrandDto {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly productCount: number;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}
