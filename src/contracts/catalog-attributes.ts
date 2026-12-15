// Attributes and options (plan docs/architecture/m2-catalog-admin-plan.md section 3.3).
// Framework-free: safe to import from client code.
import { z } from 'zod';
import { nonEmptyPatch, zLine } from './catalog-admin-common';

export const ATTRIBUTE_TYPES = [
  'single_select',
  'multi_select',
  'number',
  'boolean',
  'text',
] as const;
export type AttributeType = (typeof ATTRIBUTE_TYPES)[number];

/** Types that carry options. */
export const SELECT_TYPES: ReadonlySet<AttributeType> = new Set(['single_select', 'multi_select']);

const attributeCode = z.string().regex(/^[a-z][a-z0-9_]{1,40}$/);
const optionCode = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,60}$/);

const nameField = z.strictObject({ name: zLine(80) });
const labelField = z.strictObject({ label: zLine(80) });

// ---- Attributes ------------------------------------------------------------------------------

export const attributeCreateBody = z.strictObject({
  code: attributeCode,
  type: z.enum(ATTRIBUTE_TYPES),
  unit: zLine(20).nullable().optional(),
  isFilterable: z.boolean().optional(),
  isDiscovery: z.boolean().optional(),
  showOnPdp: z.boolean().optional(),
  isVariantAxis: z.boolean().optional(),
  position: z.int().min(0).max(100_000).optional(),
  translations: z.strictObject({ az: nameField, en: nameField.nullable().optional() }),
});
export type AttributeCreateBody = z.infer<typeof attributeCreateBody>;

/** JSON Merge Patch. `code` is immutable. `translations.en: null` removes the English name. */
export const attributePatchBody = z
  .strictObject({
    type: z.enum(ATTRIBUTE_TYPES).optional(),
    unit: zLine(20).nullable().optional(),
    isFilterable: z.boolean().optional(),
    isDiscovery: z.boolean().optional(),
    showOnPdp: z.boolean().optional(),
    isVariantAxis: z.boolean().optional(),
    position: z.int().min(0).max(100_000).optional(),
    translations: z
      .strictObject({ az: nameField.optional(), en: nameField.nullable().optional() })
      .refine(nonEmptyPatch, { message: 'empty_patch' })
      .optional(),
  })
  .refine(nonEmptyPatch, { message: 'empty_patch' });
export type AttributePatchBody = z.infer<typeof attributePatchBody>;

// ---- Options ---------------------------------------------------------------------------------

export const optionCreateBody = z.strictObject({
  code: optionCode,
  translations: z.strictObject({ az: labelField, en: labelField.nullable().optional() }),
});
export type OptionCreateBody = z.infer<typeof optionCreateBody>;

export const optionPatchBody = z
  .strictObject({
    code: optionCode.optional(),
    translations: z
      .strictObject({ az: labelField.optional(), en: labelField.nullable().optional() })
      .refine(nonEmptyPatch, { message: 'empty_patch' })
      .optional(),
  })
  .refine(nonEmptyPatch, { message: 'empty_patch' });
export type OptionPatchBody = z.infer<typeof optionPatchBody>;

/** `PUT /admin/attributes/{id}/options/order`: every option id of the attribute exactly once. */
export const optionOrderBody = z.strictObject({
  optionIds: z.array(z.uuid()).min(1).max(500),
});
export type OptionOrderBody = z.infer<typeof optionOrderBody>;

export const optionParams = z.strictObject({ id: z.uuid(), optionId: z.uuid() });

// ---- DTOs ------------------------------------------------------------------------------------

export interface AttributeOptionDto {
  readonly id: string;
  readonly code: string;
  readonly position: number;
  readonly translations: {
    readonly az: { readonly label: string } | null;
    readonly en: { readonly label: string } | null;
  };
}

export interface AttributeDto {
  readonly id: string;
  readonly code: string;
  readonly type: AttributeType;
  readonly unit: string | null;
  readonly isFilterable: boolean;
  readonly isDiscovery: boolean;
  readonly showOnPdp: boolean;
  readonly isVariantAxis: boolean;
  readonly position: number;
  readonly translations: {
    readonly az: { readonly name: string } | null;
    readonly en: { readonly name: string } | null;
  };
  readonly options: readonly AttributeOptionDto[];
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}
