// Pure step editor state: DTO -> draft -> request body, with the client-side checks.
import type {
  DiscoverySelection,
  DiscoveryStepBody,
  DiscoveryStepDto,
  DiscoveryStepType,
} from '@/contracts/discovery';
import { minorToInput, parseManat } from '../catalog/money';

export interface OptionDraft {
  /** Stable React key and DOM id part. */
  key: string;
  id?: string | undefined;
  isActive: boolean;
  mediaId: string | null;
  labelAz: string;
  labelEn: string;
  attributeOptionId: string;
  categoryId: string;
  min: string;
  max: string;
}

export interface StepDraft {
  type: DiscoveryStepType;
  attributeId: string;
  selection: DiscoverySelection;
  isSkippable: boolean;
  titleAz: string;
  helperAz: string;
  titleEn: string;
  helperEn: string;
  options: OptionDraft[];
}

export type FieldError = 'required' | 'money' | 'range';

export function emptyOption(key: string, patch: Partial<OptionDraft> = {}): OptionDraft {
  return {
    key,
    isActive: true,
    mediaId: null,
    labelAz: '',
    labelEn: '',
    attributeOptionId: '',
    categoryId: '',
    min: '',
    max: '',
    ...patch,
  };
}

const priceText = (minor: number | null) => (minor === null ? '' : minorToInput(minor));

export function draftFrom(step: DiscoveryStepDto | null): StepDraft {
  const { az, en } = step?.translations ?? { az: null, en: null };
  return {
    type: step?.type ?? 'attribute',
    attributeId: step?.attributeId ?? '',
    selection: step?.selection ?? 'single',
    isSkippable: step?.isSkippable ?? true,
    titleAz: az?.title ?? '',
    helperAz: az?.helperText ?? '',
    titleEn: en?.title ?? '',
    helperEn: en?.helperText ?? '',
    options: (step?.options ?? []).map((o) =>
      emptyOption(o.id, {
        id: o.id,
        isActive: o.isActive,
        mediaId: o.mediaId,
        labelAz: o.translations.az?.label ?? '',
        labelEn: o.translations.en?.label ?? '',
        attributeOptionId: o.attributeOptionId ?? '',
        categoryId: o.categoryId ?? '',
        min: priceText(o.minMinor),
        max: priceText(o.maxMinor),
      }),
    ),
  };
}

/** Price text -> qepik; empty means "no bound", undefined means unreadable. */
function bound(text: string): number | null | undefined {
  if (text.trim() === '') return null;
  const parsed = parseManat(text);
  return parsed.ok ? parsed.minor : undefined;
}

/** Errors keyed by the control they belong to: `title`, `attribute`, `<optionKey>.<field>`. */
export function validateStep(draft: StepDraft): Record<string, FieldError> {
  const errors: Record<string, FieldError> = {};
  if (draft.titleAz.trim() === '') errors.title = 'required';
  if (draft.helperEn.trim() !== '' && draft.titleEn.trim() === '') errors.titleEn = 'required';
  if (draft.type === 'attribute' && draft.attributeId === '') errors.attribute = 'required';
  for (const o of draft.options) {
    if (o.labelAz.trim() === '') errors[`${o.key}.label`] = 'required';
    if (draft.type === 'attribute' && o.attributeOptionId === '') {
      errors[`${o.key}.target`] = 'required';
    } else if (draft.type === 'category_set' && o.categoryId === '') {
      errors[`${o.key}.target`] = 'required';
    } else if (draft.type === 'price_band') {
      const min = bound(o.min);
      const max = bound(o.max);
      if (min === undefined) errors[`${o.key}.min`] = 'money';
      if (max === undefined) errors[`${o.key}.max`] = 'money';
      if (min === null && max === null) errors[`${o.key}.min`] = 'required';
      if (typeof min === 'number' && typeof max === 'number' && min >= max) {
        errors[`${o.key}.max`] = 'range';
      }
    }
  }
  return errors;
}

/** Only call after `validateStep` returned no errors. */
export function stepBody(draft: StepDraft): DiscoveryStepBody {
  const text = (title: string, helper: string) => ({
    title: title.trim(),
    helperText: helper.trim() || null,
  });
  const base = {
    isSkippable: draft.isSkippable,
    translations: {
      az: text(draft.titleAz, draft.helperAz),
      en: draft.titleEn.trim() ? text(draft.titleEn, draft.helperEn) : null,
    },
  };
  const common = (o: OptionDraft) => ({
    ...(o.id ? { id: o.id } : {}),
    isActive: o.isActive,
    mediaId: o.mediaId,
    translations: {
      az: { label: o.labelAz.trim() },
      en: o.labelEn.trim() ? { label: o.labelEn.trim() } : null,
    },
  });
  if (draft.type === 'attribute') {
    return {
      ...base,
      type: 'attribute',
      attributeId: draft.attributeId,
      selection: draft.selection,
      options: draft.options.map((o) => ({
        ...common(o),
        attributeOptionId: o.attributeOptionId,
      })),
    };
  }
  if (draft.type === 'category_set') {
    return {
      ...base,
      type: 'category_set',
      selection: draft.selection,
      options: draft.options.map((o) => ({ ...common(o), categoryId: o.categoryId })),
    };
  }
  return {
    ...base,
    type: 'price_band',
    selection: 'single',
    options: draft.options.map((o) => ({
      ...common(o),
      minMinor: bound(o.min) ?? null,
      maxMinor: bound(o.max) ?? null,
    })),
  };
}

/** The saved match count still describes the option only while its target is unchanged. */
export function savedCount(step: DiscoveryStepDto | null, o: OptionDraft): number | null {
  const saved = step?.options.find((x) => x.id === o.id);
  if (!saved) return null;
  const same =
    (saved.attributeOptionId ?? '') === o.attributeOptionId &&
    (saved.categoryId ?? '') === o.categoryId &&
    priceText(saved.minMinor) === o.min &&
    priceText(saved.maxMinor) === o.max;
  return same ? saved.matchingProducts : null;
}
