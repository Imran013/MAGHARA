// Pure form logic for the product create form and editor core (docs/design/admin-products.md 3.2-3.4):
// draft <-> DTO, local validation, create and merge-patch bodies (changed keys only), the attribute
// value body per type, replace-set rules for categories/media/attribute values, server error mapping.
import type {
  AttributeValueInput,
  ProductAttributeValueDto,
  ProductCreateBody,
  ProductDto,
  ProductPatchBody,
} from '@/contracts/catalog-products';
import type { AttributeDto } from '@/contracts/catalog-attributes';
import type { CategoryDto } from '@/contracts/catalog-taxonomy';
import type { TranslationDto } from '@/contracts/catalog-admin-common';
import type { AdminFailure } from '../admin-api';
import { codePointLength, SLUG_PATTERN } from './catalog-codes';
import { EMPTY_LOCALE_TEXT, type Locale, type LocaleField, type LocaleText } from './LocaleFields';

export const PRODUCT_LIMITS: Record<LocaleField, number> = {
  name: 160,
  slug: 80,
  description: 10000,
  seoTitle: 70,
  seoDescription: 200,
};
export const PRODUCT_LOCALE_FIELDS: readonly LocaleField[] = [
  'name',
  'slug',
  'description',
  'seoTitle',
  'seoDescription',
];
/** Create asks only for name and slug (design 3.2); the editor shows all fields. */
export const CREATE_LOCALE_FIELDS: readonly LocaleField[] = ['name', 'slug'];

export const MAX_CATEGORIES = 20;
export const MAX_ATTRIBUTE_KEYS = 100;
export const MAX_OPTIONS = 50;
export const ATTRIBUTE_TEXT_MAX = 500;
const NUMBER_MAX = 1e12;
const OPTIONAL: readonly LocaleField[] = ['description', 'seoTitle', 'seoDescription'];

// ---- Drafts ----------------------------------------------------------------------------------

/** One attribute's editable value; which members matter depends on the attribute type. */
export interface AttrDraft {
  optionIds: string[];
  /** Raw input, decimal comma or dot. */
  number: string;
  boolean: '' | 'true' | 'false';
  textAz: string;
  textEn: string;
}

export const EMPTY_ATTR: AttrDraft = {
  optionIds: [],
  number: '',
  boolean: '',
  textAz: '',
  textEn: '',
};

export interface ProductDraft {
  az: LocaleText;
  en: LocaleText;
  /** The saved English translation will be removed on save. */
  enRemoved: boolean;
  /** '' means none. */
  primaryCategoryId: string;
  /** Categories besides the primary one (the primary is always included on send). */
  otherCategoryIds: string[];
  /** '' means "Brendsiz". */
  brandId: string;
  boxEligible: boolean;
  soldSeparately: boolean;
  featured: boolean;
  /** Ordered media ids. Edited by the media section (F10); carried unchanged here. */
  media: string[];
  /** Only attributes the owner changed; absence means "as saved". */
  attributes: Record<string, AttrDraft>;
}

function localeText(translation: TranslationDto | null | undefined): LocaleText {
  if (!translation) return { ...EMPTY_LOCALE_TEXT };
  return {
    name: translation.name,
    slug: translation.slug,
    description: translation.description ?? '',
    seoTitle: translation.seoTitle ?? '',
    seoDescription: translation.seoDescription ?? '',
  };
}

export function draftFromProduct(product: ProductDto | null): ProductDraft {
  const primary = product?.primaryCategoryId ?? '';
  return {
    az: localeText(product?.translations.az),
    en: localeText(product?.translations.en),
    enRemoved: false,
    primaryCategoryId: primary,
    otherCategoryIds: (product?.categoryIds ?? []).filter((id) => id !== primary),
    brandId: product?.brandId ?? '',
    boxEligible: product?.boxEligible ?? false,
    soldSeparately: product?.soldSeparately ?? true,
    featured: product?.featured ?? false,
    media: [...(product?.media ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((m) => m.mediaId),
    attributes: {},
  };
}

export function productDirty(draft: ProductDraft, baseline: ProductDto | null): boolean {
  return JSON.stringify(draft) !== JSON.stringify(draftFromProduct(baseline));
}

/** The set sent as `categoryIds`: primary first (auto-included), then the others, no duplicates. */
export function effectiveCategoryIds(draft: ProductDraft): string[] {
  const ids = draft.primaryCategoryId === '' ? [] : [draft.primaryCategoryId];
  for (const id of draft.otherCategoryIds) if (!ids.includes(id)) ids.push(id);
  return ids;
}

/** Picks a new primary: it leaves the "others" list because it is included automatically. */
export function withPrimary(draft: ProductDraft, primaryCategoryId: string): ProductDraft {
  return {
    ...draft,
    primaryCategoryId,
    otherCategoryIds: draft.otherCategoryIds.filter((id) => id !== primaryCategoryId),
  };
}

/** Toggles one "other" category; adding past the 20 limit is refused (same draft returned). */
export function toggleCategory(draft: ProductDraft, id: string, checked: boolean): ProductDraft {
  if (id === draft.primaryCategoryId) return draft;
  const has = draft.otherCategoryIds.includes(id);
  if (checked && !has) {
    if (effectiveCategoryIds(draft).length >= MAX_CATEGORIES) return draft;
    return { ...draft, otherCategoryIds: [...draft.otherCategoryIds, id] };
  }
  if (!checked && has) {
    return { ...draft, otherCategoryIds: draft.otherCategoryIds.filter((x) => x !== id) };
  }
  return draft;
}

// ---- Attribute values ------------------------------------------------------------------------

/** The saved value of one attribute as an editable draft. */
export function savedAttrDraft(product: ProductDto | null, attributeId: string): AttrDraft {
  const value: ProductAttributeValueDto | undefined = product?.attributeValues.find(
    (v) => v.attributeId === attributeId,
  );
  if (!value) return { ...EMPTY_ATTR, optionIds: [] };
  return {
    optionIds: [...value.optionIds],
    number: value.number === null ? '' : String(value.number).replace('.', ','),
    boolean: value.boolean === null ? '' : value.boolean ? 'true' : 'false',
    textAz: value.text?.az ?? '',
    textEn: value.text?.en ?? '',
  };
}

export type ParsedNumber = { ok: true; value: number } | { ok: false };

/** "12,5" / "12.5" / "-3" -> number; rejects empty, exponents, grouping, non-finite and |x| > 1e12. */
export function parseAttributeNumber(input: string): ParsedNumber {
  const text = input.trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(text)) return { ok: false };
  const value = Number(text);
  if (!Number.isFinite(value) || Math.abs(value) > NUMBER_MAX) return { ok: false };
  return { ok: true, value };
}

export type AttrErrorKey =
  'attributeNumber' | 'attributeTextAz' | 'attributeTooMany' | 'attributeInvalid';
export type AttrBody =
  { ok: true; value: AttributeValueInput | null } | { ok: false; error: AttrErrorKey };

const NORMALIZE = (value: string) => value.normalize('NFC').trim();

/**
 * Request value for one attribute by type. `null` removes the value ("Seçilməyib" / empty input).
 * Variant-axis attributes are not edited here, so the caller skips them.
 */
export function attributeBody(type: AttributeDto['type'], draft: AttrDraft): AttrBody {
  switch (type) {
    case 'single_select':
      return { ok: true, value: draft.optionIds[0] ? { optionIds: [draft.optionIds[0]] } : null };
    case 'multi_select':
      if (draft.optionIds.length === 0) return { ok: true, value: null };
      if (draft.optionIds.length > MAX_OPTIONS) return { ok: false, error: 'attributeTooMany' };
      return { ok: true, value: { optionIds: [...draft.optionIds] } };
    case 'number': {
      if (draft.number.trim() === '') return { ok: true, value: null };
      const parsed = parseAttributeNumber(draft.number);
      return parsed.ok
        ? { ok: true, value: { number: parsed.value } }
        : { ok: false, error: 'attributeNumber' };
    }
    case 'boolean':
      return draft.boolean === ''
        ? { ok: true, value: null }
        : { ok: true, value: { boolean: draft.boolean === 'true' } };
    case 'text': {
      const az = NORMALIZE(draft.textAz);
      const en = NORMALIZE(draft.textEn);
      if (az === '' && en === '') return { ok: true, value: null };
      if (az === '' || codePointLength(az) > ATTRIBUTE_TEXT_MAX) {
        return { ok: false, error: 'attributeTextAz' };
      }
      if (codePointLength(en) > ATTRIBUTE_TEXT_MAX) return { ok: false, error: 'attributeInvalid' };
      return { ok: true, value: { text: { az, ...(en !== '' ? { en } : {}) } } };
    }
  }
}

/** Order-insensitive JSON of a body, for "did this attribute change". */
function canonical(value: AttributeValueInput | null): string {
  if (value !== null && 'optionIds' in value) {
    return JSON.stringify({ optionIds: [...value.optionIds].sort() });
  }
  return JSON.stringify(value);
}

export const isEditableAttribute = (attribute: AttributeDto) =>
  !(attribute.type === 'single_select' && attribute.isVariantAxis);

/** attribute id -> new body for every attribute whose draft differs from the saved value. */
function changedAttributes(
  draft: ProductDraft,
  base: ProductDto | null,
  attributes: readonly AttributeDto[],
): Record<string, AttributeValueInput | null> {
  const out: Record<string, AttributeValueInput | null> = {};
  for (const attribute of attributes) {
    const mine = draft.attributes[attribute.id];
    if (!mine || !isEditableAttribute(attribute)) continue;
    const next = attributeBody(attribute.type, mine);
    if (!next.ok) continue;
    const saved = attributeBody(attribute.type, savedAttrDraft(base, attribute.id));
    const before = saved.ok ? saved.value : null;
    if (canonical(next.value) !== canonical(before)) out[attribute.id] = next.value;
  }
  return out;
}

// ---- Validation ------------------------------------------------------------------------------

export type ProductErrorKey =
  | 'tooLong'
  | 'empty'
  | 'control'
  | 'slug'
  | 'slugTaken'
  | 'nameTaken'
  | 'enNameRequired'
  | 'slugLocked'
  | 'categoriesInvalid'
  | 'categoriesTooMany'
  | 'attributesTooMany'
  | AttrErrorKey;

/** Keys: `az.name`, `en.slug`, `primaryCategoryId`, `categoryIds`, `attributeValues`, `attr:<id>`. */
export type ProductErrors = Record<string, ProductErrorKey>;

export const attrErrorKey = (attributeId: string) => `attr:${attributeId}`;

const CONTROL = /[\p{Cc}\p{Cf}]/u;
const isMultiline = (field: LocaleField) => field === 'description' || field === 'seoDescription';

function normalize(value: string, multiline: boolean): string {
  const text = value.normalize('NFC');
  return (multiline ? text.replace(/\r\n?/g, '\n') : text).trim();
}

function textError(
  field: LocaleField,
  raw: string,
  required: boolean,
): ProductErrorKey | undefined {
  const value = normalize(raw, isMultiline(field));
  if (value === '') return required ? 'empty' : undefined;
  if (codePointLength(value) > PRODUCT_LIMITS[field]) return 'tooLong';
  if (CONTROL.test(isMultiline(field) ? value.replace(/\n/g, '') : value)) return 'control';
  if (field === 'slug' && !SLUG_PATTERN.test(value)) return 'slug';
  return undefined;
}

const hasEnglish = (en: LocaleText) => Object.values(en).some((v) => v.trim() !== '');

export function validateProduct(
  draft: ProductDraft,
  attributes: readonly AttributeDto[] = [],
  base: ProductDto | null = null,
): ProductErrors {
  const errors: ProductErrors = {};
  for (const field of PRODUCT_LOCALE_FIELDS) {
    const key = textError(field, draft.az[field], field === 'name');
    if (key) errors[`az.${field}`] = key;
  }
  if (!draft.enRemoved) {
    if (draft.en.name.trim() === '' && hasEnglish(draft.en)) errors['en.name'] = 'enNameRequired';
    for (const field of PRODUCT_LOCALE_FIELDS) {
      if (errors[`en.${field}`]) continue;
      const key = textError(field, draft.en[field], false);
      if (key) errors[`en.${field}`] = key;
    }
  }
  if (effectiveCategoryIds(draft).length > MAX_CATEGORIES) errors.categoryIds = 'categoriesTooMany';
  for (const attribute of attributes) {
    const mine = draft.attributes[attribute.id];
    if (!mine || !isEditableAttribute(attribute)) continue;
    const body = attributeBody(attribute.type, mine);
    if (!body.ok) errors[attrErrorKey(attribute.id)] = body.error;
  }
  if (Object.keys(changedAttributes(draft, base, attributes)).length > MAX_ATTRIBUTE_KEYS) {
    errors.attributeValues = 'attributesTooMany';
  }
  return errors;
}

// ---- Bodies ----------------------------------------------------------------------------------

type LocaleCreate = NonNullable<ProductCreateBody['translations']['en']>;

function createLocale(text: LocaleText, fields: readonly LocaleField[]): LocaleCreate {
  const body: Record<string, string> = { name: normalize(text.name, false) };
  for (const field of fields) {
    if (field === 'name') continue;
    const value = normalize(text[field], isMultiline(field));
    if (value !== '') body[field] = value;
  }
  return body as LocaleCreate;
}

/** Create body (always a draft product). English only when any English input exists. */
export function createBody(
  draft: ProductDraft,
  attributes: readonly AttributeDto[] = [],
): ProductCreateBody {
  const categoryIds = effectiveCategoryIds(draft);
  const attributeValues = changedAttributes(draft, null, attributes);
  const nonNull = Object.fromEntries(
    Object.entries(attributeValues).filter(([, value]) => value !== null),
  ) as Record<string, AttributeValueInput>;
  return {
    translations: {
      az: createLocale(draft.az, PRODUCT_LOCALE_FIELDS),
      ...(hasEnglish(draft.en) ? { en: createLocale(draft.en, PRODUCT_LOCALE_FIELDS) } : {}),
    },
    ...(draft.brandId !== '' ? { brandId: draft.brandId } : {}),
    ...(categoryIds.length > 0 ? { categoryIds } : {}),
    ...(draft.primaryCategoryId !== '' ? { primaryCategoryId: draft.primaryCategoryId } : {}),
    boxEligible: draft.boxEligible,
    soldSeparately: draft.soldSeparately,
    featured: draft.featured,
    ...(draft.media.length > 0 ? { media: draft.media } : {}),
    ...(Object.keys(nonNull).length > 0 ? { attributeValues: nonNull } : {}),
  };
}

type LocalePatch = Record<string, string | null>;

function patchLocale(draft: LocaleText, saved: TranslationDto | null): LocalePatch {
  const out: LocalePatch = {};
  const old = localeText(saved);
  for (const field of PRODUCT_LOCALE_FIELDS) {
    const value = normalize(draft[field], isMultiline(field));
    if (value === old[field]) continue;
    if (value === '') {
      if (OPTIONAL.includes(field)) out[field] = null; // name and slug cannot be cleared
    } else {
      out[field] = value;
    }
  }
  return out;
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

/**
 * JSON Merge Patch with only the keys that differ from `base`; null when nothing changed.
 * `categoryIds` and `media` replace the whole set, so they are sent in full when they changed.
 */
export function patchBody(
  draft: ProductDraft,
  base: ProductDto,
  attributes: readonly AttributeDto[] = [],
): ProductPatchBody | null {
  const body: Record<string, unknown> = {};
  const was = draftFromProduct(base);

  if (draft.primaryCategoryId !== was.primaryCategoryId) {
    body.primaryCategoryId = draft.primaryCategoryId === '' ? null : draft.primaryCategoryId;
  }
  const ids = effectiveCategoryIds(draft);
  if (!sameSet(ids, base.categoryIds)) body.categoryIds = ids;
  if (draft.brandId !== was.brandId) body.brandId = draft.brandId === '' ? null : draft.brandId;
  if (draft.boxEligible !== base.boxEligible) body.boxEligible = draft.boxEligible;
  if (draft.soldSeparately !== base.soldSeparately) body.soldSeparately = draft.soldSeparately;
  if (draft.featured !== base.featured) body.featured = draft.featured;
  if (draft.media.join() !== was.media.join()) body.media = [...draft.media];

  const translations: Record<string, unknown> = {};
  const az = patchLocale(draft.az, base.translations.az);
  if (Object.keys(az).length > 0) translations.az = az;
  if (draft.enRemoved) {
    if (base.translations.en) translations.en = null;
  } else if (base.translations.en === null) {
    if (hasEnglish(draft.en)) translations.en = createLocale(draft.en, PRODUCT_LOCALE_FIELDS);
  } else {
    const en = patchLocale(draft.en, base.translations.en);
    if (Object.keys(en).length > 0) translations.en = en;
  }
  if (Object.keys(translations).length > 0) body.translations = translations;

  const values = changedAttributes(draft, base, attributes);
  if (Object.keys(values).length > 0) body.attributeValues = values;

  return Object.keys(body).length > 0 ? (body as ProductPatchBody) : null;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * After a 412: keeps only the parts of `mine` (draft vs the copy the owner opened) that still differ
 * on the reloaded server copy (`still`), so "apply my changes" never reverts the other user's edits.
 * Replace-set values (arrays, attribute bodies) are kept or dropped as a whole.
 */
export function keepStillNeeded(
  mine: Record<string, unknown>,
  still: Record<string, unknown> | null,
): ProductPatchBody | null {
  if (still === null) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(mine)) {
    if (!(key in still)) continue;
    const other = still[key];
    if (key === 'attributeValues' && isRecord(value) && isRecord(other)) {
      const kept = Object.fromEntries(Object.entries(value).filter(([id]) => id in other));
      if (Object.keys(kept).length > 0) out[key] = kept;
    } else if (key !== 'attributeValues' && isRecord(value) && isRecord(other)) {
      const sub = keepStillNeeded(value, other);
      if (sub) out[key] = sub;
    } else {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? (out as ProductPatchBody) : null;
}

// ---- Server errors and restriction ------------------------------------------------------------

/** Locale of a pointer segment that exists in both locales: the one the owner actually edited. */
function editedLocale(draft: ProductDraft, base: ProductDto | null, field: LocaleField): Locale {
  const saved = localeText(base?.translations.az)[field];
  return draft.az[field].trim() !== saved ? 'az' : 'en';
}

/** Server field errors -> message keys. Unknown codes are ignored (the generic failure text shows). */
export function serverFieldErrors(
  failure: AdminFailure,
  draft: ProductDraft,
  base: ProductDto | null,
  attributes: readonly AttributeDto[] = [],
): ProductErrors {
  const errors: ProductErrors = {};
  const f = failure.fields;
  const locked = base?.status === 'published';
  if (f.slug === 'slug-taken') errors[`${editedLocale(draft, base, 'slug')}.slug`] = 'slugTaken';
  if (f.name === 'name-taken') errors[`${editedLocale(draft, base, 'name')}.name`] = 'nameTaken';
  if (failure.status !== 422) return errors;
  if (locked && f.slug !== undefined && f.slug !== 'slug-taken') errors['az.slug'] = 'slugLocked';
  if (f.categoryIds !== undefined) errors.categoryIds = 'categoriesInvalid';
  if (f.primaryCategoryId !== undefined) errors.primaryCategoryId = 'categoriesInvalid';
  if (f.attributeValues !== undefined) errors.attributeValues = 'attributesTooMany';
  for (const attribute of attributes) {
    if (f[attribute.id] !== undefined) errors[attrErrorKey(attribute.id)] = 'attributeInvalid';
  }
  if (Object.keys(errors).length === 0) {
    for (const field of PRODUCT_LOCALE_FIELDS) {
      if (errors[`az.${field}`] || errors[`en.${field}`]) continue;
      const code = f[field];
      if (code === undefined || code === 'slug-taken' || code === 'name-taken') continue;
      errors[`${editedLocale(draft, base, field)}.${field}`] =
        code === 'too_long' ? 'tooLong' : field === 'slug' ? 'slug' : 'empty';
    }
  }
  return errors;
}

/**
 * True when saving removes the product's effective age restriction: it is restricted now and no
 * selected category is restricted (design 3.3). The server decides; this only warns before submit.
 */
export function liftsRestriction(
  draft: ProductDraft,
  base: ProductDto | null,
  categories: readonly CategoryDto[],
): boolean {
  if (base === null || !base.effective.isRestricted || categories.length === 0) return false;
  const selected = new Set(effectiveCategoryIds(draft));
  return !categories.some((c) => selected.has(c.id) && c.effective.isRestricted);
}

// ---- Error display helpers --------------------------------------------------------------------

/** DOM id of the control an error key belongs to (ErrorSummary links focus it). */
export function errorFieldId(key: string): string {
  if (key === 'primaryCategoryId') return 'prod-primary';
  if (key === 'categoryIds') return 'prod-categories';
  if (key === 'attributeValues') return 'prod-attributes-title';
  if (key.startsWith('attr:')) return `attr-${key.slice(5)}`;
  return `prod-${key.replace('.', '-')}`;
}

/** Error keys in page order: Azerbaijani fields, categories, attributes, then English fields. */
export function orderedErrorKeys(errors: ProductErrors): string[] {
  const rank = (key: string) =>
    key.startsWith('az.')
      ? 0
      : key === 'primaryCategoryId'
        ? 1
        : key === 'categoryIds'
          ? 2
          : key.startsWith('attr')
            ? 3
            : 4;
  return Object.keys(errors).sort((a, b) => rank(a) - rank(b));
}

/** Locale-field errors keyed for `LocaleFields`. */
export function localeFieldErrors<T>(
  errors: ProductErrors,
  message: (key: ProductErrorKey, field: LocaleField) => T,
): Partial<Record<`${Locale}.${LocaleField}`, T>> {
  const out: Partial<Record<`${Locale}.${LocaleField}`, T>> = {};
  for (const locale of ['az', 'en'] as const) {
    for (const field of PRODUCT_LOCALE_FIELDS) {
      const key = errors[`${locale}.${field}`];
      if (key) out[`${locale}.${field}`] = message(key, field);
    }
  }
  return out;
}
