// Pure form logic for the category editor (docs/design/admin-catalog.md 2.3-2.4): draft <-> DTO,
// local validation, create and merge-patch bodies (changed fields only), server error mapping.
import type {
  CategoryCreateBody,
  CategoryDto,
  CategoryPatchBody,
  CategoryStatus,
} from '@/contracts/catalog-taxonomy';
import type { TranslationDto } from '@/contracts/catalog-admin-common';
import type { AdminFailure } from '../admin-api';
import { codePointLength, SLUG_PATTERN } from './catalog-codes';
import {
  EMPTY_LOCALE_TEXT,
  englishNameMissing,
  type Locale,
  type LocaleField,
  type LocaleText,
} from './LocaleFields';

export const CATEGORY_LIMITS: Record<LocaleField, number> = {
  name: 120,
  slug: 80,
  description: 2000,
  seoTitle: 70,
  seoDescription: 200,
};
export const LOCALE_FIELDS: readonly LocaleField[] = [
  'name',
  'slug',
  'description',
  'seoTitle',
  'seoDescription',
];
const OPTIONAL: readonly LocaleField[] = ['description', 'seoTitle', 'seoDescription'];

export type CategoryField = `${Locale}.${LocaleField}` | 'parentId';
export type CategoryErrorKey =
  | 'tooLong'
  | 'empty'
  | 'control'
  | 'slug'
  | 'slugTaken'
  | 'nameTaken'
  | 'enNameRequired'
  | 'invalidParent';
export type CategoryErrors = Partial<Record<CategoryField, CategoryErrorKey>>;

export interface CategoryDraft {
  az: LocaleText;
  en: LocaleText;
  /** The saved English translation will be removed on save. */
  enRemoved: boolean;
  /** '' is the root. */
  parentId: string;
  status: CategoryStatus;
  ageRestricted: boolean;
  restrictedSalesEnabled: boolean;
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

export function draftFromCategory(
  category: CategoryDto | null,
  defaultParentId: string | null = null,
): CategoryDraft {
  return {
    az: localeText(category?.translations.az),
    en: localeText(category?.translations.en),
    enRemoved: false,
    parentId: category ? (category.parentId ?? '') : (defaultParentId ?? ''),
    status: category?.status ?? 'draft',
    ageRestricted: category?.ageRestricted ?? false,
    restrictedSalesEnabled: category?.restrictedSalesEnabled ?? false,
  };
}

export function categoryDirty(
  draft: CategoryDraft,
  baseline: CategoryDto | null,
  defaultParentId: string | null = null,
): boolean {
  return JSON.stringify(draft) !== JSON.stringify(draftFromCategory(baseline, defaultParentId));
}

const CONTROL = /[\p{Cc}\p{Cf}]/u;

function normalize(value: string, multiline: boolean): string {
  const text = value.normalize('NFC');
  return (multiline ? text.replace(/\r\n?/g, '\n') : text).trim();
}
const isMultiline = (field: LocaleField) => field === 'description' || field === 'seoDescription';

function textError(
  field: LocaleField,
  raw: string,
  required: boolean,
): CategoryErrorKey | undefined {
  const value = normalize(raw, isMultiline(field));
  if (value === '') return required ? 'empty' : undefined;
  if (codePointLength(value) > CATEGORY_LIMITS[field]) return 'tooLong';
  if (CONTROL.test(isMultiline(field) ? value.replace(/\n/g, '') : value)) return 'control';
  if (field === 'slug' && !SLUG_PATTERN.test(value)) return 'slug';
  return undefined;
}

export function validateCategory(draft: CategoryDraft): CategoryErrors {
  const errors: CategoryErrors = {};
  for (const field of LOCALE_FIELDS) {
    const key = textError(field, draft.az[field], field === 'name');
    if (key) errors[`az.${field}`] = key;
  }
  if (!draft.enRemoved) {
    if (englishNameMissing(draft.en)) errors['en.name'] = 'enNameRequired';
    for (const field of LOCALE_FIELDS) {
      if (errors[`en.${field}`]) continue;
      const key = textError(field, draft.en[field], false);
      if (key) errors[`en.${field}`] = key;
    }
  }
  return errors;
}

type LocaleCreate = NonNullable<CategoryCreateBody['translations']['en']>;

function createLocale(text: LocaleText): LocaleCreate {
  const body: Record<string, string> = { name: normalize(text.name, false) };
  for (const field of LOCALE_FIELDS) {
    if (field === 'name') continue;
    const value = normalize(text[field], isMultiline(field));
    if (value !== '') body[field] = value;
  }
  return body as LocaleCreate;
}

/** Create body. English is sent only when any English input exists. */
export function createBody(draft: CategoryDraft): CategoryCreateBody {
  const hasEn = Object.values(draft.en).some((v) => v.trim() !== '');
  return {
    ...(draft.parentId !== '' ? { parentId: draft.parentId } : {}),
    ...(draft.status !== 'draft' ? { status: draft.status } : {}),
    ...(draft.ageRestricted ? { ageRestricted: true } : {}),
    ...(draft.restrictedSalesEnabled ? { restrictedSalesEnabled: true } : {}),
    translations: {
      az: createLocale(draft.az),
      ...(hasEn ? { en: createLocale(draft.en) } : {}),
    },
  };
}

type LocalePatch = Record<string, string | null>;

function patchLocale(draft: LocaleText, saved: TranslationDto | null): LocalePatch {
  const out: LocalePatch = {};
  const old = localeText(saved);
  for (const field of LOCALE_FIELDS) {
    const value = normalize(draft[field], isMultiline(field));
    if (value === old[field]) continue;
    if (value === '') {
      if (OPTIONAL.includes(field)) out[field] = null; // slug and name cannot be cleared
    } else {
      out[field] = value;
    }
  }
  return out;
}

/** JSON Merge Patch with only the fields that differ from `base`; null when nothing changed. */
export function patchBody(draft: CategoryDraft, base: CategoryDto): CategoryPatchBody | null {
  const body: Record<string, unknown> = {};
  if ((draft.parentId || null) !== base.parentId) body.parentId = draft.parentId || null;
  if (draft.status !== base.status) body.status = draft.status;
  if (draft.ageRestricted !== base.ageRestricted) body.ageRestricted = draft.ageRestricted;
  if (draft.restrictedSalesEnabled !== base.restrictedSalesEnabled) {
    body.restrictedSalesEnabled = draft.restrictedSalesEnabled;
  }
  const translations: Record<string, unknown> = {};
  const az = patchLocale(draft.az, base.translations.az);
  if (Object.keys(az).length > 0) translations.az = az;
  if (draft.enRemoved) {
    if (base.translations.en) translations.en = null;
  } else if (base.translations.en === null) {
    if (Object.values(draft.en).some((v) => v.trim() !== '')) {
      translations.en = createLocale(draft.en);
    }
  } else {
    const en = patchLocale(draft.en, base.translations.en);
    if (Object.keys(en).length > 0) translations.en = en;
  }
  if (Object.keys(translations).length > 0) body.translations = translations;
  return Object.keys(body).length > 0 ? (body as CategoryPatchBody) : null;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * After a 412: keeps only the parts of `mine` (draft vs the copy the owner opened) that still differ
 * on the reloaded server copy (`still`), so "apply my changes" never reverts the other user's edits.
 */
export function keepStillNeeded(
  mine: Record<string, unknown>,
  still: Record<string, unknown> | null,
): CategoryPatchBody | null {
  if (still === null) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(mine)) {
    if (!(key in still)) continue;
    const other = still[key];
    if (isRecord(value) && isRecord(other)) {
      const sub = keepStillNeeded(value, other);
      if (sub) out[key] = sub;
    } else {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? (out as CategoryPatchBody) : null;
}

/** Locale of a pointer segment that exists in both locales: the one the owner actually edited. */
function editedLocale(draft: CategoryDraft, base: CategoryDto | null, field: LocaleField): Locale {
  const saved = localeText(base?.translations.az)[field];
  return draft.az[field].trim() !== saved ? 'az' : 'en';
}

/** Server field errors -> message keys. Unknown codes are ignored (the generic failure text shows). */
export function serverFieldErrors(
  failure: AdminFailure,
  draft: CategoryDraft,
  base: CategoryDto | null,
): CategoryErrors {
  const errors: CategoryErrors = {};
  const f = failure.fields;
  if (f.slug === 'slug-taken') errors[`${editedLocale(draft, base, 'slug')}.slug`] = 'slugTaken';
  if (f.name === 'name-taken') errors[`${editedLocale(draft, base, 'name')}.name`] = 'nameTaken';
  if (f.parentId !== undefined && failure.status === 422) errors.parentId = 'invalidParent';
  if (failure.status === 422 && errors.parentId === undefined) {
    for (const field of LOCALE_FIELDS) {
      const code = f[field];
      if (code === undefined) continue;
      const locale = editedLocale(draft, base, field);
      errors[`${locale}.${field}`] =
        code === 'too_long' ? 'tooLong' : field === 'slug' ? 'slug' : 'empty';
    }
  }
  return errors;
}

/**
 * True when saving lowers protection (design 2.4): sales switched on, restriction cleared, or the
 * category moved out of a restricted branch. The server decides; this only warns before submit.
 */
export function reducesRestriction(
  draft: CategoryDraft,
  base: CategoryDto | null,
  categories: readonly CategoryDto[],
): boolean {
  if (draft.restrictedSalesEnabled && !(base?.restrictedSalesEnabled ?? false)) return true;
  if (base === null) return false;
  if (base.ageRestricted && !draft.ageRestricted) return true;
  if ((draft.parentId || null) !== base.parentId && base.effective.isRestricted) {
    const parent = categories.find((c) => c.id === draft.parentId);
    const newBranchRestricted = parent?.effective.isRestricted ?? false;
    return !draft.ageRestricted && !newBranchRestricted;
  }
  return false;
}
