// Pure form logic for the gift box editor: draft <-> DTO, local validation, create and merge-patch
// bodies (changed keys only), publish requirement mapping. Locale, category and media handling reuse
// the product form so both editors behave the same.
import type { GiftBoxCreateBody, GiftBoxDto, GiftBoxPatchBody } from '@/lib/giftboxes/contract';
import { MAX_GIFT_BOX_COMPONENTS } from '@/lib/giftboxes/contract';
import type { AdminFailure } from '../admin-api';
import { parseManat, minorToInput } from '../catalog/money';
import {
  createBody,
  draftFromProduct,
  patchBody,
  serverFieldErrors,
  validateProduct,
  type ProductDraft,
  type ProductErrors,
} from '../catalog/product-form';
import { publishRequirements } from '../catalog/publish-requirements';

export const SKU_PATTERN = /^[A-Za-z0-9._-]{2,40}$/;
export const QUANTITY_MAX = 100;

export interface ComponentDraft {
  variantId: string;
  /** Raw input; validated as a whole number 1..100. */
  quantity: string;
  /** Display only: never sent. */
  sku: string;
  name: string;
  productStatus: string;
  available: number | null;
}

export interface GiftBoxDraft extends ProductDraft {
  sku: string;
  /** Manat text, decimal comma. */
  price: string;
  packagingOptionId: string;
  components: ComponentDraft[];
}

export function draftFromBox(box: GiftBoxDto | null): GiftBoxDraft {
  const variant = box?.variants[0];
  return {
    ...draftFromProduct(box),
    sku: variant?.sku ?? '',
    price: variant ? minorToInput(variant.priceMinor) : '',
    packagingOptionId: box?.composition.packaging?.id ?? '',
    components: (box?.composition.components ?? []).map((c) => ({
      variantId: c.variantId,
      quantity: String(c.quantity),
      sku: c.sku,
      name: c.name ?? c.sku,
      productStatus: c.productStatus,
      available: c.available,
    })),
  };
}

/** What counts for "unsaved": display-only component fields are left out. */
function core(draft: GiftBoxDraft): string {
  const { components, ...rest } = draft;
  return JSON.stringify({
    ...rest,
    components: components.map((c) => [c.variantId, c.quantity.trim()]),
  });
}

export function giftBoxDirty(draft: GiftBoxDraft, base: GiftBoxDto | null): boolean {
  return core(draft) !== core(draftFromBox(base));
}

// ---- Validation ------------------------------------------------------------------------------

export type BoxErrorKey =
  | 'skuEmpty'
  | 'skuPattern'
  | 'skuTaken'
  | 'priceEmpty'
  | 'priceFormat'
  | 'priceDecimals'
  | 'priceRange'
  | 'packagingRequired'
  | 'packagingInvalid'
  | 'quantity'
  | 'componentsTooMany'
  | 'componentsInvalid';

/** Keys: `sku`, `price`, `packagingOptionId`, `components`, `qty:<variantId>`. */
export type BoxErrors = Record<string, BoxErrorKey>;

const PRICE_KEY = {
  empty: 'priceEmpty',
  format: 'priceFormat',
  decimals: 'priceDecimals',
  range: 'priceRange',
} as const;

export function parseQuantity(text: string): number | null {
  const value = text.trim();
  if (!/^\d{1,3}$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 && n <= QUANTITY_MAX ? n : null;
}

export const quantityKey = (variantId: string) => `qty:${variantId}`;

export function validateBox(draft: GiftBoxDraft): { product: ProductErrors; box: BoxErrors } {
  const box: BoxErrors = {};
  const sku = draft.sku.trim();
  if (sku === '') box.sku = 'skuEmpty';
  else if (!SKU_PATTERN.test(sku)) box.sku = 'skuPattern';
  const price = parseManat(draft.price);
  if (!price.ok) box.price = PRICE_KEY[price.reason];
  if (draft.packagingOptionId === '') box.packagingOptionId = 'packagingRequired';
  if (draft.components.length > MAX_GIFT_BOX_COMPONENTS) box.components = 'componentsTooMany';
  for (const c of draft.components) {
    if (parseQuantity(c.quantity) === null) box[quantityKey(c.variantId)] = 'quantity';
  }
  return { product: validateProduct(draft), box };
}

/** Server field errors for the box-only fields. */
export function serverBoxErrors(failure: AdminFailure): BoxErrors {
  const out: BoxErrors = {};
  const f = failure.fields;
  if (f.sku === 'sku-taken') out.sku = 'skuTaken';
  if (failure.status !== 422) return out;
  if (f.packagingOptionId !== undefined) out.packagingOptionId = 'packagingInvalid';
  if (f.components !== undefined || f.variantId !== undefined) out.components = 'componentsInvalid';
  return out;
}

/** Shared locale/category errors come from the product mapper; box-only fields from `serverBoxErrors`. */
export function serverErrors(
  failure: AdminFailure,
  draft: GiftBoxDraft,
  base: GiftBoxDto | null,
): { product: ProductErrors; box: BoxErrors } {
  return { product: serverFieldErrors(failure, draft, base), box: serverBoxErrors(failure) };
}

/** DOM id of the control an error key belongs to. */
export function boxFieldId(key: string): string {
  if (key === 'sku') return 'box-sku';
  if (key === 'price') return 'box-price';
  if (key === 'packagingOptionId') return 'box-packaging';
  if (key === 'components') return 'box-components-title';
  if (key.startsWith('qty:')) return `box-qty-${key.slice(4)}`;
  if (key === 'primaryCategoryId' || key === 'categoryIds') return 'box-primary';
  return `box-${key.replace('.', '-')}`;
}

// ---- Bodies ----------------------------------------------------------------------------------

const componentBodies = (draft: GiftBoxDraft) =>
  draft.components.map((c) => ({ variantId: c.variantId, quantity: Number(c.quantity.trim()) }));

const priceOf = (draft: GiftBoxDraft): number => {
  const price = parseManat(draft.price);
  return price.ok ? price.minor : 0;
};

/** Product-only keys are not part of the strict box contract. */
const PRODUCT_ONLY = new Set(['boxEligible', 'soldSeparately', 'attributeValues']);
const withoutProductOnly = (body: object) =>
  Object.fromEntries(Object.entries(body).filter(([key]) => !PRODUCT_ONLY.has(key)));

export function createBoxBody(draft: GiftBoxDraft): GiftBoxCreateBody {
  return {
    ...withoutProductOnly(createBody(draft)),
    sku: draft.sku.trim(),
    priceMinor: priceOf(draft),
    packagingOptionId: draft.packagingOptionId,
    components: componentBodies(draft),
  } as GiftBoxCreateBody;
}

/** Merge patch with only what differs from `base`; null when nothing changed. */
export function patchBoxBody(draft: GiftBoxDraft, base: GiftBoxDto): GiftBoxPatchBody | null {
  const body: Record<string, unknown> = withoutProductOnly(patchBody(draft, base) ?? {});
  const was = draftFromBox(base);
  if (draft.sku.trim() !== was.sku) body.sku = draft.sku.trim();
  if (priceOf(draft) !== priceOf(was)) body.priceMinor = priceOf(draft);
  if (draft.packagingOptionId !== was.packagingOptionId) {
    body.packagingOptionId = draft.packagingOptionId;
  }
  if (JSON.stringify(componentBodies(draft)) !== JSON.stringify(componentBodies(was))) {
    body.components = componentBodies(draft);
  }
  return Object.keys(body).length > 0 ? (body as GiftBoxPatchBody) : null;
}

// ---- Publish requirements --------------------------------------------------------------------

export type BoxRequirementKey =
  | 'packagingNotActive'
  | 'componentsRequired'
  | 'componentNotPublished'
  | 'name'
  | 'slug'
  | 'azTexts'
  | 'primaryCategory'
  | 'variants'
  | 'media'
  | 'other';

export interface BoxRequirement {
  key: BoxRequirementKey;
  targetId: string | null;
}

const BOX_REASONS: Record<string, BoxRequirement> = {
  'packaging-not-active': { key: 'packagingNotActive', targetId: 'box-packaging' },
  'components-required': { key: 'componentsRequired', targetId: 'box-components-title' },
  'component-not-published': { key: 'componentNotPublished', targetId: 'box-components-title' },
};

/** Publish 422 `errors[]` (field -> code) to one line per unmet requirement, box rules first. */
export function boxPublishRequirements(fields: Record<string, string>): BoxRequirement[] {
  const out: BoxRequirement[] = [];
  const rest: Record<string, string> = {};
  for (const [field, code] of Object.entries(fields)) {
    const reason = BOX_REASONS[code];
    if (reason) out.push(reason);
    else rest[field] = code;
  }
  if (out.length === 0 || Object.keys(rest).length > 0) {
    for (const item of publishRequirements(rest)) {
      const target =
        item.key === 'variants' ? 'box-price' : (item.targetId?.replace(/^prod-/, 'box-') ?? null);
      out.push({ key: item.key, targetId: target });
    }
  }
  return out;
}

/** Capacity hint: total pieces against the packaging slots; informational, never blocks a save. */
export function capacityUsed(draft: GiftBoxDraft): number {
  return draft.components.reduce((sum, c) => sum + (parseQuantity(c.quantity) ?? 0), 0);
}
