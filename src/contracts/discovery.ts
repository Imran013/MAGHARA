// Guided gift discovery contracts (backlog S3.5/S3.6). Framework-free: safe to import from client code.
import { z } from 'zod';
import { nonEmptyPatch, zLine, zMultiline } from './catalog-admin-common';
import {
  DEFAULT_PUBLIC_LIMIT,
  MAX_CURSOR_CHARS,
  MAX_PRICE_MINOR,
  type PublicImage,
  type PublicProductItem,
} from './catalog-public';
import { LOCALES, type Locale } from './locales';

export const DISCOVERY_STATUSES = ['draft', 'active', 'archived'] as const;
export type DiscoveryStatus = (typeof DISCOVERY_STATUSES)[number];
export const DISCOVERY_STEP_TYPES = ['attribute', 'category_set', 'price_band'] as const;
export type DiscoveryStepType = (typeof DISCOVERY_STEP_TYPES)[number];
export const DISCOVERY_SELECTIONS = ['single', 'multi'] as const;
export type DiscoverySelection = (typeof DISCOVERY_SELECTIONS)[number];

export const MAX_DISCOVERY_STEPS = 10;
export const MAX_DISCOVERY_OPTIONS = 24;
/** Selected option ids in one results request (bounded by the 2 KB query string). */
export const MAX_DISCOVERY_SELECTED = 40;
/** Fewer results than this relaxes answered steps, last first. */
export const DISCOVERY_MIN_RESULTS = 3;

// ---- Admin requests ---------------------------------------------------------------------------

export const discoveryFlowCreateBody = z.strictObject({ name: zLine(120) });
export type DiscoveryFlowCreateBody = z.infer<typeof discoveryFlowCreateBody>;

/** `active` is reached only through the activate action. */
export const discoveryFlowPatchBody = z
  .strictObject({
    name: zLine(120).optional(),
    status: z.enum(['draft', 'archived']).optional(),
  })
  .refine(nonEmptyPatch, { message: 'empty_patch' });
export type DiscoveryFlowPatchBody = z.infer<typeof discoveryFlowPatchBody>;

const stepText = z.strictObject({
  title: zLine(120),
  helperText: zMultiline(300).nullable().optional(),
});
const optionText = z.strictObject({ label: zLine(80) });
const optionTranslations = z.strictObject({ az: optionText, en: optionText.nullable().optional() });

const optionBase = {
  /** Keep the id of an existing option of this step (public result URLs carry option ids). */
  id: z.uuid().optional(),
  isActive: z.boolean().optional(),
  mediaId: z.uuid().nullable().optional(),
  translations: optionTranslations,
};
const price = z.int().min(0).max(MAX_PRICE_MINOR);

const attributeStepOption = z.strictObject({ ...optionBase, attributeOptionId: z.uuid() });
const categoryStepOption = z.strictObject({ ...optionBase, categoryId: z.uuid() });
const priceStepOption = z
  .strictObject({
    ...optionBase,
    minMinor: price.nullable().optional(),
    maxMinor: price.nullable().optional(),
  })
  .refine((o) => o.minMinor != null || o.maxMinor != null, {
    message: 'price_bound_required',
    path: ['minMinor'],
  })
  .refine((o) => o.minMinor == null || o.maxMinor == null || o.minMinor < o.maxMinor, {
    message: 'min_not_below_max',
    path: ['maxMinor'],
  });

const stepBase = {
  isSkippable: z.boolean().optional(),
  translations: z.strictObject({ az: stepText, en: stepText.nullable().optional() }),
};
const options = <T extends z.ZodType>(item: T) => z.array(item).max(MAX_DISCOVERY_OPTIONS);

/** Body of step create and replace. Options are the full ordered list. */
export const discoveryStepBody = z.discriminatedUnion('type', [
  z.strictObject({
    ...stepBase,
    type: z.literal('attribute'),
    attributeId: z.uuid(),
    selection: z.enum(DISCOVERY_SELECTIONS),
    options: options(attributeStepOption),
  }),
  z.strictObject({
    ...stepBase,
    type: z.literal('category_set'),
    selection: z.enum(DISCOVERY_SELECTIONS),
    options: options(categoryStepOption),
  }),
  z.strictObject({
    ...stepBase,
    type: z.literal('price_band'),
    selection: z.literal('single'),
    options: options(priceStepOption),
  }),
]);
export type DiscoveryStepBody = z.infer<typeof discoveryStepBody>;

export const discoveryStepOrderBody = z.strictObject({
  ids: z.array(z.uuid()).max(MAX_DISCOVERY_STEPS),
});
export type DiscoveryStepOrderBody = z.infer<typeof discoveryStepOrderBody>;

export const discoveryStepParams = z.object({ id: z.uuid(), stepId: z.uuid() });

// ---- Admin responses --------------------------------------------------------------------------

export interface DiscoveryOptionDto {
  readonly id: string;
  readonly isActive: boolean;
  readonly mediaId: string | null;
  readonly attributeOptionId: string | null;
  readonly categoryId: string | null;
  readonly minMinor: number | null;
  readonly maxMinor: number | null;
  readonly translations: {
    readonly az: { readonly label: string } | null;
    readonly en: { readonly label: string } | null;
  };
  /** Publicly visible products and gift boxes matching this option alone. */
  readonly matchingProducts: number;
}

export interface DiscoveryStepDto {
  readonly id: string;
  readonly type: DiscoveryStepType;
  readonly attributeId: string | null;
  readonly selection: DiscoverySelection;
  readonly isSkippable: boolean;
  readonly translations: {
    readonly az: { readonly title: string; readonly helperText: string | null } | null;
    readonly en: { readonly title: string; readonly helperText: string | null } | null;
  };
  readonly options: readonly DiscoveryOptionDto[];
}

export interface DiscoveryFlowSummaryDto {
  readonly id: string;
  readonly name: string;
  readonly status: DiscoveryStatus;
  readonly stepCount: number;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DiscoveryFlowDto extends Omit<DiscoveryFlowSummaryDto, 'stepCount'> {
  readonly steps: readonly DiscoveryStepDto[];
}

// ---- Public requests --------------------------------------------------------------------------

export const discoveryQuery = z.looseObject({ locale: z.enum(LOCALES).default('az') });

export const discoveryResultsQuery = z.looseObject({
  locale: z.enum(LOCALES).default('az'),
  option: z
    .preprocess(
      (v) => (v === undefined || Array.isArray(v) ? v : [v]),
      z.array(z.uuid()).max(MAX_DISCOVERY_SELECTED),
    )
    .optional(),
  relax: z.enum(['true', 'false']).default('true'),
  limit: z
    .string()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.int().min(1).max(100))
    .default(DEFAULT_PUBLIC_LIMIT),
  cursor: z
    .string()
    .max(MAX_CURSOR_CHARS)
    .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
    .optional(),
});
export type DiscoveryResultsQuery = z.output<typeof discoveryResultsQuery>;

// ---- Public responses -------------------------------------------------------------------------

export interface PublicDiscoveryStep {
  readonly id: string;
  readonly type: DiscoveryStepType;
  readonly selection: DiscoverySelection;
  readonly skippable: boolean;
  readonly title: string;
  readonly helperText: string | null;
  readonly options: readonly {
    readonly id: string;
    readonly label: string;
    readonly image: PublicImage | null;
  }[];
}

export interface PublicDiscovery {
  /** `null` when no flow is active. */
  readonly flow: { readonly id: string; readonly steps: readonly PublicDiscoveryStep[] } | null;
}

export interface PublicDiscoveryResults {
  readonly items: readonly PublicProductItem[];
  readonly nextCursor: string | null;
  /** Answered steps that were dropped to reach the minimum result count, in flow order. */
  readonly relaxedStepIds: readonly string[];
  readonly appliedFilters: {
    readonly locale: Locale;
    readonly optionIds: readonly string[];
    readonly relax: boolean;
  };
  /** First page only: number of items matching the applied (possibly relaxed) answers. */
  readonly total?: number;
  /** First page only: per answered step, matches after applying the answers up to that step. */
  readonly stepCounts?: readonly { readonly stepId: string; readonly count: number }[];
}
