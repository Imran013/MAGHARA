// Pure form rules for a brand: mirrors `brandCreateBody` / `brandPatchBody` so most errors show before
// a request, and maps server field codes to message keys under `admin.catalog.errors`.
import type { BrandDto } from '@/contracts/catalog-taxonomy';
import type { AdminFailure } from '../admin-api';
import { SLUG_PATTERN, codePointLength } from './catalog-codes';

export type BrandField = 'name' | 'slug';
export type FieldErrorKey = 'tooLong' | 'empty' | 'control' | 'slug' | 'slugTaken' | 'nameTaken';

export const BRAND_NAME_MAX = 80;
export const BRAND_SLUG_MAX = 80;

const CONTROL = /[\p{Cc}\p{Cf}]/u;

export interface BrandDraft {
  name: string;
  slug: string;
}

/** Client-side check of a draft. Returns only the fields that are invalid. */
export function validateBrand(draft: BrandDraft): Partial<Record<BrandField, FieldErrorKey>> {
  const errors: Partial<Record<BrandField, FieldErrorKey>> = {};
  const name = draft.name.normalize('NFC').trim();
  if (name === '') errors.name = 'empty';
  else if (codePointLength(name) > BRAND_NAME_MAX) errors.name = 'tooLong';
  else if (CONTROL.test(name)) errors.name = 'control';
  const slug = draft.slug.trim();
  if (slug !== '' && (slug.length > BRAND_SLUG_MAX || !SLUG_PATTERN.test(slug))) {
    errors.slug = 'slug';
  }
  return errors;
}

/**
 * Request body: create sends the slug only when typed; patch sends only changed fields. Returns null
 * for a patch that changes nothing.
 */
export function brandBody(
  draft: BrandDraft,
  original: BrandDto | null,
): { name?: string; slug?: string } | null {
  const name = draft.name.normalize('NFC').trim();
  const slug = draft.slug.trim();
  if (original === null) return slug === '' ? { name } : { name, slug };
  const body: { name?: string; slug?: string } = {};
  if (name !== original.name) body.name = name;
  if (slug !== '' && slug !== original.slug) body.slug = slug;
  return Object.keys(body).length === 0 ? null : body;
}

/** True when the draft differs from the saved brand (or from empty for a new brand). */
export function brandDirty(draft: BrandDraft, original: BrandDto | null): boolean {
  if (original === null) return draft.name.trim() !== '' || draft.slug.trim() !== '';
  return draft.name.trim() !== original.name || draft.slug.trim() !== original.slug;
}

/** Server field errors (name/slug codes) -> message keys. Unknown codes are ignored (generic text). */
export function serverFieldErrors(
  failure: AdminFailure,
): Partial<Record<BrandField, FieldErrorKey>> {
  const errors: Partial<Record<BrandField, FieldErrorKey>> = {};
  const { name, slug } = failure.fields;
  if (name === 'name-taken') errors.name = 'nameTaken';
  else if (name === 'too_long') errors.name = 'tooLong';
  else if (name !== undefined && failure.status === 422) errors.name = 'empty';
  if (slug === 'slug-taken') errors.slug = 'slugTaken';
  else if (slug === 'too_long' || (slug !== undefined && failure.status === 422)) {
    errors.slug = 'slug';
  }
  return errors;
}

/** 409 on delete because products still use the brand. */
export function isInUse(failure: AdminFailure): boolean {
  return failure.status === 409 && failure.fields.id === 'in-use';
}
