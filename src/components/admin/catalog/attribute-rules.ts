// Pure rules for the attribute form (docs/design/admin-catalog.md 4.2): which controls a type allows,
// client-side validation that mirrors `attributeCreateBody` / `attributePatchBody`, request bodies and
// the mapping of server field codes to message keys under `admin.catalog.errors`.
import type {
  AttributeCreateBody,
  AttributeDto,
  AttributePatchBody,
  AttributeType,
} from '@/contracts/catalog-attributes';
import type { AdminFailure } from '../admin-api';
import { codePointLength } from './catalog-codes';

export const ATTRIBUTE_CODE_PATTERN = /^[a-z][a-z0-9_]{1,40}$/;
export const ATTRIBUTE_NAME_MAX = 80;
export const ATTRIBUTE_UNIT_MAX = 20;
export const POSITION_MAX = 100_000;

const CONTROL = /[\p{Cc}\p{Cf}]/u;

export type AttributeField =
  | 'code'
  | 'type'
  | 'unit'
  | 'isFilterable'
  | 'isDiscovery'
  | 'isVariantAxis'
  | 'position'
  | 'name'
  | 'enName';

export type AttributeErrorKey =
  | 'empty'
  | 'tooLong'
  | 'control'
  | 'codePattern'
  | 'codeTaken'
  | 'position'
  | 'enNameRequired'
  | 'unitRequiresNumber'
  | 'typeInUse'
  | 'typeHasOptions'
  | 'axisInUse'
  | 'axisRequiresSingle'
  | 'textNotFilterable';

export interface AttributeDraft {
  code: string;
  type: AttributeType;
  unit: string;
  isFilterable: boolean;
  isDiscovery: boolean;
  showOnPdp: boolean;
  isVariantAxis: boolean;
  position: string;
  name: string;
  enName: string;
  /** The saved English name will be removed on save. */
  enRemoved: boolean;
}

export const EMPTY_ATTRIBUTE_DRAFT: AttributeDraft = {
  code: '',
  type: 'single_select',
  unit: '',
  isFilterable: false,
  isDiscovery: false,
  showOnPdp: true,
  isVariantAxis: false,
  position: '',
  name: '',
  enName: '',
  enRemoved: false,
};

export function draftFromAttribute(a: AttributeDto | null): AttributeDraft {
  if (a === null) return { ...EMPTY_ATTRIBUTE_DRAFT };
  return {
    code: a.code,
    type: a.type,
    unit: a.unit ?? '',
    isFilterable: a.isFilterable,
    isDiscovery: a.isDiscovery,
    showOnPdp: a.showOnPdp,
    isVariantAxis: a.isVariantAxis,
    position: String(a.position),
    name: a.translations.az?.name ?? '',
    enName: a.translations.en?.name ?? '',
    enRemoved: false,
  };
}

/** What a type allows. The API rejects the others with 422, so the form never offers them. */
export interface TypeRules {
  unit: boolean;
  filterable: boolean;
  discovery: boolean;
  variantAxis: boolean;
}

export function typeRules(type: AttributeType): TypeRules {
  return {
    unit: type === 'number',
    filterable: type !== 'text',
    discovery: type !== 'text',
    variantAxis: type === 'single_select',
  };
}

/** Result of switching the type: the draft with now-invalid values cleared, and whether any were. */
export function applyType(
  draft: AttributeDraft,
  type: AttributeType,
): { draft: AttributeDraft; cleared: boolean } {
  const rules = typeRules(type);
  let cleared = false;
  const next: AttributeDraft = { ...draft, type };
  if (!rules.filterable && next.isFilterable) {
    next.isFilterable = false;
    cleared = true;
  }
  if (!rules.discovery && next.isDiscovery) {
    next.isDiscovery = false;
    cleared = true;
  }
  if (!rules.variantAxis && next.isVariantAxis) {
    next.isVariantAxis = false;
    cleared = true;
  }
  if (!rules.unit && next.unit !== '') {
    next.unit = '';
    cleared = true;
  }
  return { draft: next, cleared };
}

/** The type is fixed once an attribute has options (the server also refuses it when values exist). */
export function typeLocked(attribute: AttributeDto | null): boolean {
  return attribute !== null && attribute.options.length > 0;
}

const lineProblem = (value: string, max: number): AttributeErrorKey | null => {
  if (codePointLength(value) > max) return 'tooLong';
  if (CONTROL.test(value)) return 'control';
  return null;
};

/** Client-side check of a draft. Returns only the fields that are invalid. */
export function validateAttribute(
  draft: AttributeDraft,
  creating: boolean,
): Partial<Record<AttributeField, AttributeErrorKey>> {
  const errors: Partial<Record<AttributeField, AttributeErrorKey>> = {};
  if (creating && !ATTRIBUTE_CODE_PATTERN.test(draft.code.trim())) errors.code = 'codePattern';
  const name = draft.name.normalize('NFC').trim();
  if (name === '') errors.name = 'empty';
  else {
    const problem = lineProblem(name, ATTRIBUTE_NAME_MAX);
    if (problem) errors.name = problem;
  }
  const en = draft.enName.normalize('NFC').trim();
  if (!draft.enRemoved && en !== '') {
    const problem = lineProblem(en, ATTRIBUTE_NAME_MAX);
    if (problem) errors.enName = problem;
  }
  const unit = draft.unit.normalize('NFC').trim();
  if (typeRules(draft.type).unit && unit !== '') {
    const problem = lineProblem(unit, ATTRIBUTE_UNIT_MAX);
    if (problem) errors.unit = problem;
  }
  const position = draft.position.trim();
  if (position !== '') {
    const n = Number(position);
    if (!/^\d+$/.test(position) || n > POSITION_MAX) errors.position = 'position';
  }
  return errors;
}

function positionOf(draft: AttributeDraft): number | undefined {
  const p = draft.position.trim();
  return p === '' ? undefined : Number(p);
}

export function createBody(draft: AttributeDraft): AttributeCreateBody {
  const en = draft.enName.normalize('NFC').trim();
  const rules = typeRules(draft.type);
  const unit = draft.unit.normalize('NFC').trim();
  const position = positionOf(draft);
  return {
    code: draft.code.trim(),
    type: draft.type,
    ...(rules.unit && unit !== '' ? { unit } : {}),
    isFilterable: rules.filterable && draft.isFilterable,
    isDiscovery: rules.discovery && draft.isDiscovery,
    showOnPdp: draft.showOnPdp,
    isVariantAxis: rules.variantAxis && draft.isVariantAxis,
    ...(position === undefined ? {} : { position }),
    translations: {
      az: { name: draft.name.normalize('NFC').trim() },
      ...(en === '' ? {} : { en: { name: en } }),
    },
  };
}

/** JSON Merge Patch of what differs from `original`; null when nothing does. */
export function patchBody(
  draft: AttributeDraft,
  original: AttributeDto,
): AttributePatchBody | null {
  const body: {
    type?: AttributeType;
    unit?: string | null;
    isFilterable?: boolean;
    isDiscovery?: boolean;
    showOnPdp?: boolean;
    isVariantAxis?: boolean;
    position?: number;
    translations?: { az?: { name: string }; en?: { name: string } | null };
  } = {};
  const rules = typeRules(draft.type);
  if (draft.type !== original.type) body.type = draft.type;
  const unit = rules.unit ? draft.unit.normalize('NFC').trim() : '';
  const nextUnit = unit === '' ? null : unit;
  if (nextUnit !== original.unit) body.unit = nextUnit;
  const flag = (key: 'isFilterable' | 'isDiscovery' | 'isVariantAxis', allowed: boolean) => {
    const value = allowed && draft[key];
    if (value !== original[key]) body[key] = value;
  };
  flag('isFilterable', rules.filterable);
  flag('isDiscovery', rules.discovery);
  flag('isVariantAxis', rules.variantAxis);
  if (draft.showOnPdp !== original.showOnPdp) body.showOnPdp = draft.showOnPdp;
  const position = positionOf(draft);
  if (position !== undefined && position !== original.position) body.position = position;
  const name = draft.name.normalize('NFC').trim();
  const en = draft.enName.normalize('NFC').trim();
  const translations: { az?: { name: string }; en?: { name: string } | null } = {};
  if (name !== (original.translations.az?.name ?? '')) translations.az = { name };
  if (draft.enRemoved) {
    if (original.translations.en !== null) translations.en = null;
  } else if (en !== (original.translations.en?.name ?? '') && en !== '') {
    translations.en = { name: en };
  } else if (en === '' && original.translations.en !== null) {
    translations.en = null;
  }
  if (Object.keys(translations).length > 0) body.translations = translations;
  return Object.keys(body).length === 0 ? null : (body as AttributePatchBody);
}

/** After a 412: drop the parts of `mine` that the fresh server copy already has. */
export function dropApplied(
  mine: AttributePatchBody,
  server: AttributeDto,
): AttributePatchBody | null {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(mine)) {
    if (key === 'translations') continue;
    if ((server as unknown as Record<string, unknown>)[key] !== value) next[key] = value;
  }
  const tr = mine.translations;
  if (tr) {
    const kept: Record<string, unknown> = {};
    if (tr.az && tr.az.name !== (server.translations.az?.name ?? '')) kept.az = tr.az;
    if (tr.en !== undefined) {
      const same =
        tr.en === null
          ? server.translations.en === null
          : tr.en.name === server.translations.en?.name;
      if (!same) kept.en = tr.en;
    }
    if (Object.keys(kept).length > 0) next.translations = kept;
  }
  return Object.keys(next).length === 0 ? null : (next as AttributePatchBody);
}

/** True when the draft differs from the saved attribute (or from empty for a new one). */
export function attributeDirty(draft: AttributeDraft, original: AttributeDto | null): boolean {
  if (original === null) {
    const empty = EMPTY_ATTRIBUTE_DRAFT;
    return (Object.keys(empty) as (keyof AttributeDraft)[]).some(
      (key) =>
        (typeof draft[key] === 'string' ? (draft[key] as string).trim() : draft[key]) !==
        empty[key],
    );
  }
  return patchBody(draft, original) !== null;
}

/** Server field errors -> message keys. Unknown codes are ignored (the generic failure text shows). */
export function serverFieldErrors(
  failure: AdminFailure,
  changed: { type: boolean; axis: boolean },
): Partial<Record<AttributeField, AttributeErrorKey>> {
  const errors: Partial<Record<AttributeField, AttributeErrorKey>> = {};
  const f = failure.fields;
  if (f.code === 'code-taken') errors.code = 'codeTaken';
  if (f.type === 'in-use') {
    if (changed.axis && !changed.type) errors.isVariantAxis = 'axisInUse';
    else errors.type = 'typeInUse';
  }
  if (f.type === 'has-options') errors.type = 'typeHasOptions';
  if (f.unit === 'unit-requires-number') errors.unit = 'unitRequiresNumber';
  if (f.isVariantAxis === 'axis-requires-single-select')
    errors.isVariantAxis = 'axisRequiresSingle';
  if (f.isFilterable === 'text-not-filterable') errors.isFilterable = 'textNotFilterable';
  if (f.isDiscovery === 'text-not-filterable') errors.isDiscovery = 'textNotFilterable';
  if (failure.status === 422) {
    if (f.name === 'too_long') errors.name = 'tooLong';
    else if (f.name !== undefined && errors.name === undefined) errors.name = 'empty';
    if (f.position !== undefined) errors.position = 'position';
    if (f.code !== undefined && errors.code === undefined) errors.code = 'codePattern';
  }
  return errors;
}

/** 409 `in-use` on delete. */
export function isInUse(failure: AdminFailure): boolean {
  return failure.status === 409 && Object.values(failure.fields).includes('in-use');
}
