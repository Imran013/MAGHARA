// Pure rules for the option dialog (docs/design/admin-catalog.md 4.3): validation mirroring
// `optionCreateBody` / `optionPatchBody`, request bodies, dirty state and server error mapping.
import type {
  AttributeOptionDto,
  OptionCreateBody,
  OptionPatchBody,
} from '@/contracts/catalog-attributes';
import type { AdminFailure } from '../admin-api';
import { codePointLength, foldToCode } from './catalog-codes';

export const OPTION_CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,60}$/;
export const OPTION_LABEL_MAX = 80;

const CONTROL = /[\p{Cc}\p{Cf}]/u;

export type OptionField = 'label' | 'code' | 'enLabel';
export type OptionErrorKey = 'empty' | 'tooLong' | 'control' | 'optionCodePattern' | 'codeTaken';

export interface OptionDraft {
  label: string;
  code: string;
  /** False while the code still follows the label (create mode prefill). */
  codeEdited: boolean;
  enLabel: string;
  enRemoved: boolean;
}

export function draftFromOption(option: AttributeOptionDto | null): OptionDraft {
  return {
    label: option?.translations.az?.label ?? '',
    code: option?.code ?? '',
    codeEdited: option !== null,
    enLabel: option?.translations.en?.label ?? '',
    enRemoved: false,
  };
}

/** Typing the label re-suggests the code until the owner has edited the code themselves. */
export function withLabel(draft: OptionDraft, label: string): OptionDraft {
  return draft.codeEdited ? { ...draft, label } : { ...draft, label, code: foldToCode(label) };
}

export function withCode(draft: OptionDraft, code: string): OptionDraft {
  return { ...draft, code, codeEdited: true };
}

const lineProblem = (value: string): OptionErrorKey | null => {
  if (codePointLength(value) > OPTION_LABEL_MAX) return 'tooLong';
  if (CONTROL.test(value)) return 'control';
  return null;
};

const norm = (value: string) => value.normalize('NFC').trim();

export function validateOption(draft: OptionDraft): Partial<Record<OptionField, OptionErrorKey>> {
  const errors: Partial<Record<OptionField, OptionErrorKey>> = {};
  const label = norm(draft.label);
  if (label === '') errors.label = 'empty';
  else {
    const problem = lineProblem(label);
    if (problem) errors.label = problem;
  }
  if (!OPTION_CODE_PATTERN.test(draft.code.trim())) errors.code = 'optionCodePattern';
  const en = norm(draft.enLabel);
  if (!draft.enRemoved && en !== '') {
    const problem = lineProblem(en);
    if (problem) errors.enLabel = problem;
  }
  return errors;
}

export function createOptionBody(draft: OptionDraft): OptionCreateBody {
  const en = norm(draft.enLabel);
  return {
    code: draft.code.trim(),
    translations: { az: { label: norm(draft.label) }, ...(en ? { en: { label: en } } : {}) },
  };
}

/** Only what differs from the saved option; null when nothing does. */
export function patchOptionBody(
  draft: OptionDraft,
  original: AttributeOptionDto,
): OptionPatchBody | null {
  const patch: {
    code?: string;
    translations?: { az?: { label: string }; en?: { label: string } | null };
  } = {};
  const code = draft.code.trim();
  if (code !== original.code) patch.code = code;
  const translations: NonNullable<typeof patch.translations> = {};
  const label = norm(draft.label);
  if (label !== (original.translations.az?.label ?? '')) translations.az = { label };
  const savedEn = original.translations.en?.label ?? null;
  const en = norm(draft.enLabel);
  if (draft.enRemoved || en === '') {
    if (savedEn !== null) translations.en = null;
  } else if (en !== savedEn) {
    translations.en = { label: en };
  }
  if (Object.keys(translations).length > 0) patch.translations = translations;
  return Object.keys(patch).length === 0 ? null : (patch as OptionPatchBody);
}

export function optionDirty(draft: OptionDraft, original: AttributeOptionDto | null): boolean {
  if (original === null) {
    return norm(draft.label) !== '' || draft.codeEdited || norm(draft.enLabel) !== '';
  }
  return patchOptionBody(draft, original) !== null;
}

/** Server field errors -> message keys; unknown codes fall through to the generic failure text. */
export function serverOptionErrors(
  failure: AdminFailure,
): Partial<Record<OptionField, OptionErrorKey>> {
  const errors: Partial<Record<OptionField, OptionErrorKey>> = {};
  const f = failure.fields;
  if (f.code === 'code-taken') errors.code = 'codeTaken';
  if (failure.status === 422) {
    if (f.label === 'too_long') errors.label = 'tooLong';
    else if (f.label !== undefined) errors.label = 'empty';
    if (f.code !== undefined && errors.code === undefined) errors.code = 'optionCodePattern';
  }
  return errors;
}
