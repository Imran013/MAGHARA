// Pure form rules for the four delivery records. Bodies are checked with the contract schemas, so
// the limits live in one place; only the text -> value conversion happens here.
import {
  MAX_ZONE_AREAS,
  methodCreateBody,
  methodPatchBody,
  pickupPointCreateBody,
  pickupPointPatchBody,
  rateCreateBody,
  ratePatchBody,
  zoneCreateBody,
  zonePatchBody,
} from '@/contracts/delivery';
import type { AdminFailure } from '../admin-api';
import { minorToInput, parseManat } from '../catalog/money';
import type { Kind, Records } from './delivery-api';

/** Flat string values keyed by control name; `az.name`, `en.address` and so on for translations. */
export type Draft = Record<string, string>;

export const TEXT_FIELDS = {
  zone: ['name'],
  method: ['name', 'description', 'leadTime'],
  rate: [],
  point: ['name', 'address', 'hours'],
} as const satisfies Record<Kind, readonly string[]>;

export type ErrorKey =
  | 'required'
  | 'invalid'
  | 'code'
  | 'codeTaken'
  | 'price'
  | 'areas'
  | 'areaTaken'
  | 'tooManyAreas'
  | 'rateTaken'
  | 'notPickup'
  | 'gone';
export interface FieldError {
  key: ErrorKey;
  area?: string;
}
export type Errors = Record<string, FieldError>;

const areaText = (a: { city: string; district?: string | null | undefined }) =>
  a.district ? `${a.city}, ${a.district}` : a.city;

/** One area per line: "City" or "City, District". */
export function parseAreas(text: string): { city: string; district: string | null }[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => {
      const [city = '', ...rest] = line.split(',');
      return { city: city.trim(), district: rest.join(',').trim() || null };
    });
}

export function draftFrom<K extends Kind>(kind: K, row: Records[K] | null): Draft {
  const draft: Draft = { status: 'active' };
  for (const locale of ['az', 'en'] as const) {
    for (const field of TEXT_FIELDS[kind]) draft[`${locale}.${field}`] = '';
  }
  if (kind === 'zone') draft.areas = '';
  if (kind === 'method') Object.assign(draft, { code: '', type: 'courier' });
  if (kind === 'rate') Object.assign(draft, { methodId: '', zoneId: '', price: '', freeOver: '' });
  if (kind === 'point') draft.methodId = '';
  if (row === null) return draft;

  const data = row as unknown as {
    status?: string;
    areas?: Records['zone']['areas'];
    code?: string;
    type?: string;
    methodId?: string;
    zoneId?: string;
    priceMinor?: number;
    freeOverMinor?: number | null;
    translations?: Record<'az' | 'en', Record<string, string | null> | null>;
  };
  for (const locale of ['az', 'en'] as const) {
    for (const field of TEXT_FIELDS[kind]) {
      draft[`${locale}.${field}`] = data.translations?.[locale]?.[field] ?? '';
    }
  }
  if (data.status) draft.status = data.status;
  if (data.areas) draft.areas = data.areas.map(areaText).join('\n');
  if (data.code !== undefined) Object.assign(draft, { code: data.code, type: data.type });
  if (data.methodId !== undefined) draft.methodId = data.methodId;
  if (data.priceMinor !== undefined) {
    draft.zoneId = data.zoneId ?? '';
    draft.price = minorToInput(data.priceMinor);
    draft.freeOver = data.freeOverMinor == null ? '' : minorToInput(data.freeOverMinor);
  }
  return draft;
}

function translations(kind: Kind, draft: Draft, row: unknown) {
  const of = (locale: 'az' | 'en') => {
    const out: Record<string, string | null> = {};
    let any = false;
    for (const field of TEXT_FIELDS[kind]) {
      const value = (draft[`${locale}.${field}`] ?? '').trim();
      if (value !== '') any = true;
      out[field] = field === 'name' ? value : value || null;
    }
    return any ? out : null;
  };
  const en = of('en');
  const saved = (row as { translations?: { en: unknown } } | null)?.translations?.en;
  // Emptying every English field removes a saved translation.
  return { az: of('az') ?? { name: '' }, ...(en ? { en } : saved ? { en: null } : {}) };
}

const SCHEMAS = {
  zone: [zoneCreateBody, zonePatchBody],
  method: [methodCreateBody, methodPatchBody],
  rate: [rateCreateBody, ratePatchBody],
  point: [pickupPointCreateBody, pickupPointPatchBody],
} as const;

/** Schema issue path -> control name. */
function controlFor(path: readonly PropertyKey[]): string {
  const [head, locale, field] = path.map(String);
  if (head === 'translations') return `${locale}.${field ?? 'name'}`;
  if (head === 'priceMinor') return 'price';
  if (head === 'freeOverMinor') return 'freeOver';
  return head ?? '';
}

/** Request body for a create (`row === null`) or an edit, or the field errors. */
export function buildBody<K extends Kind>(
  kind: K,
  draft: Draft,
  row: Records[K] | null,
): { ok: true; body: object } | { ok: false; errors: Errors } {
  const errors: Errors = {};
  const body: Record<string, unknown> = {};
  if (kind === 'rate') {
    const price = parseManat(draft.price ?? '');
    if (price.ok) body.priceMinor = price.minor;
    else errors.price = { key: 'price' };
    const freeText = (draft.freeOver ?? '').trim();
    const free = freeText === '' ? null : parseManat(freeText);
    if (free && !free.ok) errors.freeOver = { key: 'price' };
    else body.freeOverMinor = free ? free.minor : null;
    if (row === null) {
      for (const field of ['methodId', 'zoneId']) {
        if (!draft[field]) errors[field] = { key: 'required' };
        body[field] = draft[field];
      }
    }
  } else {
    body.status = draft.status;
    body.translations = translations(kind, draft, row);
    if (kind === 'zone') {
      const areas = parseAreas(draft.areas ?? '');
      if (areas.length > MAX_ZONE_AREAS) errors.areas = { key: 'tooManyAreas' };
      body.areas = areas;
    }
    if (kind === 'method') {
      body.code = (draft.code ?? '').trim();
      if (row === null) body.type = draft.type;
    }
    if (kind === 'point' && row === null) {
      if (!draft.methodId) errors.methodId = { key: 'required' };
      body.methodId = draft.methodId;
    }
  }

  const parsed = SCHEMAS[kind][row === null ? 0 : 1].safeParse(body);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const name = controlFor(issue.path);
      const empty = (draft[name] ?? '').trim() === '';
      errors[name] ??= {
        key: name === 'areas' ? 'areas' : empty ? 'required' : name === 'code' ? 'code' : 'invalid',
      };
    }
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, body };
}

/** Server rejections that belong to a control; empty when the general failure text fits. */
export function serverErrors(kind: Kind, draft: Draft, failure: AdminFailure): Errors {
  const f = failure.fields;
  if (kind === 'zone') {
    const index = Object.keys(f).find((key) => /^\d+$/.test(key) && f[key] === 'duplicate');
    if (index !== undefined) {
      const area = parseAreas(draft.areas ?? '')[Number(index)];
      return { areas: { key: 'areaTaken', area: area ? areaText(area) : '' } };
    }
  }
  if (f.methodId === 'not-a-pickup-method') return { methodId: { key: 'notPickup' } };
  if (f.methodId === 'not-found') return { methodId: { key: 'gone' } };
  if (f.zoneId === 'not-found') return { zoneId: { key: 'gone' } };
  // A bare 409 is the unique constraint: the method code, or the method + zone pair of a rate.
  if (failure.slug === 'conflict' && kind === 'method') return { code: { key: 'codeTaken' } };
  if (failure.slug === 'conflict' && kind === 'rate') return { zoneId: { key: 'rateTaken' } };
  return {};
}
