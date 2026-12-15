// Pure rules for the variant dialog (docs/design/admin-products.md 4.2-4.3): draft <-> DTO, local
// validation, create and merge-patch bodies, which ETag each write sends, and server error mapping.
import type {
  ProductDto,
  VariantCreateBody,
  VariantDto,
  VariantPatchBody,
} from '@/contracts/catalog-products';
import type { AdminFailure } from '../admin-api';
import { minorToInput, parseManat } from './money';

export const SKU_PATTERN = /^[A-Za-z0-9._-]{2,40}$/;
export const WEIGHT_MAX = 100_000;
export const POSITION_MAX = 100_000;

export type VariantStatusValue = 'active' | 'inactive';

export interface VariantDraft {
  sku: string;
  /** Manat text, decimal comma or dot. */
  price: string;
  compareAt: string;
  weight: string;
  /** '' on create means "server default". */
  position: string;
  status: VariantStatusValue;
  /** attribute id -> option id; '' means "Seçilməyib". */
  axis: Record<string, string>;
}

export type VariantField = 'sku' | 'price' | 'compareAt' | 'weight' | 'position';
export type VariantErrorKey =
  'skuPattern' | 'skuTaken' | 'price' | 'compareAtLow' | 'compareAtFormat' | 'weight' | 'position';
export type VariantErrors = Partial<Record<VariantField, VariantErrorKey>>;

export function draftFromVariant(variant: VariantDto | null): VariantDraft {
  return {
    sku: variant?.sku ?? '',
    price: variant ? minorToInput(variant.priceMinor) : '',
    compareAt: variant?.compareAtMinor != null ? minorToInput(variant.compareAtMinor) : '',
    weight: variant?.weightG != null ? String(variant.weightG) : '',
    position: variant ? String(variant.position) : '',
    status: variant?.status ?? 'active',
    axis: { ...(variant?.axisValues ?? {}) },
  };
}

const INTEGER = /^\d{1,6}$/;
const intIn = (text: string, max: number) => INTEGER.test(text.trim()) && Number(text) <= max;

export function validateVariant(draft: VariantDraft): VariantErrors {
  const errors: VariantErrors = {};
  if (!SKU_PATTERN.test(draft.sku.trim())) errors.sku = 'skuPattern';
  if (!parseManat(draft.price).ok) errors.price = 'price';
  if (draft.compareAt.trim() !== '' && !parseManat(draft.compareAt).ok)
    errors.compareAt = 'compareAtFormat';
  if (draft.weight.trim() !== '' && !intIn(draft.weight, WEIGHT_MAX)) errors.weight = 'weight';
  if (draft.position.trim() !== '' && !intIn(draft.position, POSITION_MAX))
    errors.position = 'position';
  return errors;
}

const minorOf = (text: string): number => {
  const parsed = parseManat(text);
  return parsed.ok ? parsed.minor : 0;
};

/** Axis choices actually made (empty selections are not sent on create). */
function chosenAxes(axis: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(axis).filter(([, option]) => option !== ''));
}

/** Call only after `validateVariant` returned no errors. */
export function createVariantBody(draft: VariantDraft): VariantCreateBody {
  const axisValues = chosenAxes(draft.axis);
  return {
    sku: draft.sku.trim(),
    priceMinor: minorOf(draft.price),
    ...(draft.compareAt.trim() !== '' ? { compareAtMinor: minorOf(draft.compareAt) } : {}),
    ...(draft.weight.trim() !== '' ? { weightG: Number(draft.weight) } : {}),
    ...(draft.position.trim() !== '' ? { position: Number(draft.position) } : {}),
    status: draft.status,
    ...(Object.keys(axisValues).length > 0 ? { axisValues } : {}),
  };
}

/** Only what differs from the saved variant; cleared optionals and axes send `null`. Null when equal. */
export function patchVariantBody(
  draft: VariantDraft,
  original: VariantDto,
): VariantPatchBody | null {
  const patch: {
    sku?: string;
    priceMinor?: number;
    compareAtMinor?: number | null;
    weightG?: number | null;
    position?: number;
    status?: VariantStatusValue;
    axisValues?: Record<string, string | null>;
  } = {};
  const sku = draft.sku.trim();
  if (sku !== original.sku) patch.sku = sku;
  const price = minorOf(draft.price);
  if (price !== original.priceMinor) patch.priceMinor = price;
  const compareAt = draft.compareAt.trim() === '' ? null : minorOf(draft.compareAt);
  if (compareAt !== original.compareAtMinor) patch.compareAtMinor = compareAt;
  const weight = draft.weight.trim() === '' ? null : Number(draft.weight);
  if (weight !== original.weightG) patch.weightG = weight;
  if (draft.position.trim() !== '' && Number(draft.position) !== original.position)
    patch.position = Number(draft.position);
  if (draft.status !== original.status) patch.status = draft.status;
  const axisValues: Record<string, string | null> = {};
  for (const id of new Set([...Object.keys(draft.axis), ...Object.keys(original.axisValues)])) {
    const chosen = draft.axis[id] ?? '';
    const saved = original.axisValues[id] ?? '';
    if (chosen === saved) continue;
    axisValues[id] = chosen === '' ? null : chosen;
  }
  if (Object.keys(axisValues).length > 0) patch.axisValues = axisValues;
  return Object.keys(patch).length === 0 ? null : (patch as VariantPatchBody);
}

export function variantDirty(draft: VariantDraft, original: VariantDto | null): boolean {
  if (original !== null) return patchVariantBody(draft, original) !== null;
  const blank = draftFromVariant(null);
  return (
    JSON.stringify({ ...draft, axis: chosenAxes(draft.axis) }) !==
    JSON.stringify({ ...blank, axis: {} })
  );
}

export type VariantWrite = 'create' | 'patch' | 'delete';

/** Create belongs to the product's variant set (product ETag); patch and delete use the variant's own. */
export function variantIfMatch(
  write: VariantWrite,
  product: Pick<ProductDto, 'version'>,
  variant: Pick<VariantDto, 'version'> | null,
): number {
  if (write === 'create' || variant === null) return product.version;
  return variant.version;
}

/** Server field errors -> message keys; unknown codes fall through to the generic failure text. */
export function serverVariantErrors(failure: AdminFailure): VariantErrors {
  const errors: VariantErrors = {};
  const f = failure.fields;
  if (f.sku === 'sku-taken') errors.sku = 'skuTaken';
  if (f.compareAtMinor === 'compare-at-too-low') errors.compareAt = 'compareAtLow';
  if (failure.status !== 422) return errors;
  if (errors.sku === undefined && f.sku !== undefined) errors.sku = 'skuPattern';
  if (errors.compareAt === undefined && f.compareAtMinor !== undefined)
    errors.compareAt = 'compareAtLow';
  if (f.priceMinor !== undefined) errors.price = 'price';
  if (f.weightG !== undefined) errors.weight = 'weight';
  if (f.position !== undefined) errors.position = 'position';
  return errors;
}

/** 409 on PATCH status: deactivating the last active variant of a published product. */
export function deactivateBlock(failure: AdminFailure): 'lastActive' | null {
  return failure.status === 409 && failure.fields.status === 'last-active-variant'
    ? 'lastActive'
    : null;
}

/** 409 on DELETE: last variant of a published product, or stock / history (`in-use`). */
export function deleteBlock(failure: AdminFailure): 'lastVariant' | 'inUse' | null {
  if (failure.status !== 409) return null;
  const codes = Object.values(failure.fields);
  if (codes.includes('last-active-variant')) return 'lastVariant';
  if (codes.includes('in-use')) return 'inUse';
  return null;
}
