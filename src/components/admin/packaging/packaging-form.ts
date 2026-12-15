// Pure form rules for a packaging option: mirrors `packagingCreateBody` / `packagingPatchBody` so most
// errors show before a request, and maps server field codes to message keys.
import type {
  PackagingCreateBody,
  PackagingDto,
  PackagingPatchBody,
  PackagingStatus,
} from '@/lib/packaging/contract';
import type { AdminFailure } from '../admin-api';
import { codePointLength } from '../catalog/catalog-codes';
import { parseManat } from '../catalog/money';

export const SKU_PATTERN = /^[A-Za-z0-9._-]{2,40}$/;
export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 1000;
const CONTROL = /[\p{Cc}\p{Cf}]/u;

export type PackagingErrorKey =
  | 'skuEmpty'
  | 'skuPattern'
  | 'skuTaken'
  | 'capacity'
  | 'priceEmpty'
  | 'priceFormat'
  | 'priceDecimals'
  | 'priceRange'
  | 'builderNeedsActive'
  | 'empty'
  | 'tooLong'
  | 'control'
  | 'enNameRequired'
  | 'invalid';

export type ErrorField =
  | 'sku'
  | 'capacitySlots'
  | 'priceMinor'
  | 'builderVisible'
  | 'az.name'
  | 'az.description'
  | 'en.name'
  | 'en.description';
export type PackagingErrors = Partial<Record<ErrorField, PackagingErrorKey>>;

export interface TextPair {
  name: string;
  description: string;
}

export interface PackagingDraft {
  sku: string;
  status: PackagingStatus;
  capacity: string;
  price: string;
  builderVisible: boolean;
  az: TextPair;
  en: TextPair;
  enRemoved: boolean;
}

const blank: TextPair = { name: '', description: '' };

/** Qepik -> "12,50" (no currency); the field label carries the unit. */
function minorText(minor: number): string {
  return `${Math.trunc(minor / 100)},${String(minor % 100).padStart(2, '0')}`;
}

export function draftFrom(dto: PackagingDto | null): PackagingDraft {
  if (dto === null) {
    return {
      sku: '',
      status: 'draft',
      capacity: '',
      price: '',
      builderVisible: false,
      az: blank,
      en: blank,
      enRemoved: false,
    };
  }
  const pair = (t: { name: string; description: string | null } | null): TextPair =>
    t ? { name: t.name, description: t.description ?? '' } : blank;
  return {
    sku: dto.sku,
    status: dto.status,
    capacity: String(dto.capacitySlots),
    price: minorText(dto.priceMinor),
    builderVisible: dto.builderVisible,
    az: pair(dto.translations.az),
    en: pair(dto.translations.en),
    enRemoved: false,
  };
}

function parseCapacity(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 100 ? n : null;
}

const norm = (v: string) => v.normalize('NFC').trim();
const descOrNull = (v: string) => (norm(v) === '' ? null : norm(v));

function nameProblem(value: string): PackagingErrorKey | null {
  const v = norm(value);
  if (v === '') return 'empty';
  if (codePointLength(v) > NAME_MAX) return 'tooLong';
  if (CONTROL.test(v)) return 'control';
  return null;
}

function descriptionProblem(value: string): PackagingErrorKey | null {
  return codePointLength(norm(value)) > DESCRIPTION_MAX ? 'tooLong' : null;
}

const PRICE_KEY = {
  empty: 'priceEmpty',
  format: 'priceFormat',
  decimals: 'priceDecimals',
  range: 'priceRange',
} as const;

export function validatePackaging(draft: PackagingDraft): PackagingErrors {
  const errors: PackagingErrors = {};
  const sku = draft.sku.trim();
  if (sku === '') errors.sku = 'skuEmpty';
  else if (!SKU_PATTERN.test(sku)) errors.sku = 'skuPattern';
  if (parseCapacity(draft.capacity) === null) errors.capacitySlots = 'capacity';
  const price = parseManat(draft.price);
  if (!price.ok) errors.priceMinor = PRICE_KEY[price.reason];
  if (draft.builderVisible && draft.status !== 'active') {
    errors.builderVisible = 'builderNeedsActive';
  }
  const azName = nameProblem(draft.az.name);
  if (azName) errors['az.name'] = azName;
  const azDesc = descriptionProblem(draft.az.description);
  if (azDesc) errors['az.description'] = azDesc;
  if (!draft.enRemoved && (norm(draft.en.name) !== '' || norm(draft.en.description) !== '')) {
    const enName = norm(draft.en.name) === '' ? 'enNameRequired' : nameProblem(draft.en.name);
    if (enName) errors['en.name'] = enName;
    const enDesc = descriptionProblem(draft.en.description);
    if (enDesc) errors['en.description'] = enDesc;
  }
  return errors;
}

type TrPatch = { name?: string; description?: string | null };

function trCreate(p: TextPair): { name: string; description?: string | null } {
  const description = descOrNull(p.description);
  return description === null ? { name: norm(p.name) } : { name: norm(p.name), description };
}

/** Create body from a validated draft. */
export function createBody(draft: PackagingDraft): PackagingCreateBody {
  const price = parseManat(draft.price);
  const enText = norm(draft.en.name) !== '';
  return {
    sku: draft.sku.trim(),
    capacitySlots: parseCapacity(draft.capacity) as number,
    priceMinor: price.ok ? price.minor : 0,
    status: draft.status,
    builderVisible: draft.status === 'active' && draft.builderVisible,
    translations: { az: trCreate(draft.az), ...(enText ? { en: trCreate(draft.en) } : {}) },
  };
}

function diffText(draft: TextPair, saved: { name: string; description: string | null }): TrPatch {
  const out: TrPatch = {};
  if (norm(draft.name) !== saved.name) out.name = norm(draft.name);
  if (descOrNull(draft.description) !== saved.description) {
    out.description = descOrNull(draft.description);
  }
  return out;
}

/** Patch body of what changed against `original`; null when nothing differs. Validated drafts only. */
export function patchBody(
  draft: PackagingDraft,
  original: PackagingDto,
): PackagingPatchBody | null {
  const body: { -readonly [K in keyof PackagingPatchBody]: PackagingPatchBody[K] } = {};
  const sku = draft.sku.trim();
  if (sku !== original.sku) body.sku = sku;
  const capacity = parseCapacity(draft.capacity) as number;
  if (capacity !== original.capacitySlots) body.capacitySlots = capacity;
  const price = parseManat(draft.price);
  if (price.ok && price.minor !== original.priceMinor) body.priceMinor = price.minor;
  if (draft.status !== original.status) body.status = draft.status;
  const visible = draft.status === 'active' && draft.builderVisible;
  if (visible !== original.builderVisible) body.builderVisible = visible;

  const translations: { az?: TrPatch; en?: TrPatch | null } = {};
  const az = diffText(draft.az, original.translations.az ?? { name: '', description: null });
  if (Object.keys(az).length > 0) translations.az = az;
  const enSaved = original.translations.en;
  if (draft.enRemoved) {
    if (enSaved) translations.en = null;
  } else if (enSaved) {
    const en = diffText(draft.en, enSaved);
    if (Object.keys(en).length > 0) translations.en = en;
  } else if (norm(draft.en.name) !== '') {
    translations.en = trCreate(draft.en);
  }
  if (Object.keys(translations).length > 0) body.translations = translations;
  return Object.keys(body).length === 0 ? null : body;
}

/** True when the draft differs from the saved row (or from empty for a new one). */
export function packagingDirty(draft: PackagingDraft, original: PackagingDto | null): boolean {
  return JSON.stringify(draft) !== JSON.stringify(draftFrom(original));
}

/** Server field codes -> message keys. Unknown codes fall back to the generic failure text. */
export function serverFieldErrors(failure: AdminFailure): PackagingErrors {
  const errors: PackagingErrors = {};
  const f = failure.fields;
  if (f.sku === 'sku-taken') errors.sku = 'skuTaken';
  else if (f.sku !== undefined) errors.sku = 'skuPattern';
  if (f.builderVisible === 'requires-active') errors.builderVisible = 'builderNeedsActive';
  if (f.capacitySlots !== undefined) errors.capacitySlots = 'capacity';
  if (f.priceMinor !== undefined) errors.priceMinor = 'priceRange';
  if (f.name !== undefined) errors['az.name'] = 'invalid';
  return errors;
}

/** 409 on delete because stock history or a gift box still uses the option. */
export function isInUse(failure: AdminFailure): boolean {
  return failure.status === 409 && failure.fields.id === 'in-use';
}
