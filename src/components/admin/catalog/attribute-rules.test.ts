import { describe, expect, it } from 'vitest';
import type { AttributeDto } from '@/contracts/catalog-attributes';
import {
  EMPTY_ATTRIBUTE_DRAFT,
  applyType,
  attributeDirty,
  createBody,
  dropApplied,
  draftFromAttribute,
  isInUse,
  patchBody,
  serverFieldErrors,
  typeLocked,
  typeRules,
  validateAttribute,
} from './attribute-rules';

const attribute: AttributeDto = {
  id: 'a1',
  code: 'size',
  type: 'single_select',
  unit: null,
  isFilterable: true,
  isDiscovery: false,
  showOnPdp: true,
  isVariantAxis: true,
  position: 3,
  translations: { az: { name: 'Ölçü' }, en: { name: 'Size' } },
  options: [],
  version: 2,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const failure = (status: number, slug: string, fields: Record<string, string>) => ({
  ok: false as const,
  status,
  slug,
  fields,
});

describe('typeRules', () => {
  it('allows the unit only on number and the axis only on single_select', () => {
    expect(typeRules('number')).toEqual({
      unit: true,
      filterable: true,
      discovery: true,
      variantAxis: false,
    });
    expect(typeRules('single_select').variantAxis).toBe(true);
    expect(typeRules('multi_select').variantAxis).toBe(false);
    expect(typeRules('boolean').unit).toBe(false);
  });

  it('forbids filter and discovery on text', () => {
    const rules = typeRules('text');
    expect(rules.filterable).toBe(false);
    expect(rules.discovery).toBe(false);
  });
});

describe('applyType', () => {
  it('clears flags the new type forbids and reports it', () => {
    const draft = { ...draftFromAttribute(attribute), isDiscovery: true };
    const { draft: next, cleared } = applyType(draft, 'text');
    expect(cleared).toBe(true);
    expect(next).toMatchObject({
      type: 'text',
      isFilterable: false,
      isDiscovery: false,
      isVariantAxis: false,
    });
  });

  it('clears the unit when leaving number and reports nothing when nothing was set', () => {
    const num = { ...EMPTY_ATTRIBUTE_DRAFT, type: 'number' as const, unit: 'kq' };
    expect(applyType(num, 'boolean').draft.unit).toBe('');
    expect(applyType(num, 'boolean').cleared).toBe(true);
    expect(applyType(EMPTY_ATTRIBUTE_DRAFT, 'number').cleared).toBe(false);
  });
});

describe('typeLocked', () => {
  it('locks the type once options exist', () => {
    expect(typeLocked(null)).toBe(false);
    expect(typeLocked(attribute)).toBe(false);
    const withOption = {
      ...attribute,
      options: [{ id: 'o', code: 's', position: 0, translations: { az: null, en: null } }],
    };
    expect(typeLocked(withOption)).toBe(true);
  });
});

describe('validateAttribute', () => {
  it('requires a code pattern on create and a name always', () => {
    expect(validateAttribute(EMPTY_ATTRIBUTE_DRAFT, true)).toEqual({
      code: 'codePattern',
      name: 'empty',
    });
    expect(validateAttribute({ ...EMPTY_ATTRIBUTE_DRAFT, code: 'Ab', name: 'x' }, true).code).toBe(
      'codePattern',
    );
    expect(validateAttribute({ ...EMPTY_ATTRIBUTE_DRAFT, code: 'ab', name: 'x' }, true)).toEqual(
      {},
    );
    expect(validateAttribute({ ...EMPTY_ATTRIBUTE_DRAFT, name: 'x' }, false)).toEqual({});
  });

  it('counts code points for the name limit and rejects control characters', () => {
    const ok = { ...EMPTY_ATTRIBUTE_DRAFT, name: '😀'.repeat(80) };
    expect(validateAttribute(ok, false)).toEqual({});
    expect(validateAttribute({ ...ok, name: '😀'.repeat(81) }, false).name).toBe('tooLong');
    expect(validateAttribute({ ...ok, name: 'a‮b' }, false).name).toBe('control');
  });

  it('checks position range and the unit only for number', () => {
    const base = { ...EMPTY_ATTRIBUTE_DRAFT, name: 'x' };
    expect(validateAttribute({ ...base, position: '100001' }, false).position).toBe('position');
    expect(validateAttribute({ ...base, position: '-1' }, false).position).toBe('position');
    expect(validateAttribute({ ...base, position: '1.5' }, false).position).toBe('position');
    expect(validateAttribute({ ...base, position: '100000' }, false)).toEqual({});
    const unit = 'x'.repeat(21);
    expect(validateAttribute({ ...base, type: 'number', unit }, false).unit).toBe('tooLong');
    expect(validateAttribute({ ...base, type: 'boolean', unit }, false)).toEqual({});
  });

  it('requires nothing extra for English unless it is invalid', () => {
    const base = { ...EMPTY_ATTRIBUTE_DRAFT, name: 'x' };
    expect(validateAttribute({ ...base, enName: '' }, false)).toEqual({});
    expect(validateAttribute({ ...base, enName: 'y'.repeat(81) }, false).enName).toBe('tooLong');
  });
});

describe('createBody', () => {
  it('omits empty optional parts and forces forbidden flags off', () => {
    const draft = {
      ...EMPTY_ATTRIBUTE_DRAFT,
      code: ' color ',
      type: 'text' as const,
      isFilterable: true,
      name: ' Rəng ',
    };
    expect(createBody(draft)).toEqual({
      code: 'color',
      type: 'text',
      isFilterable: false,
      isDiscovery: false,
      showOnPdp: true,
      isVariantAxis: false,
      translations: { az: { name: 'Rəng' } },
    });
  });

  it('sends the unit, position and English name when given', () => {
    const body = createBody({
      ...EMPTY_ATTRIBUTE_DRAFT,
      code: 'weight',
      type: 'number',
      unit: 'kq',
      position: '5',
      name: 'Çəki',
      enName: 'Weight',
    });
    expect(body).toMatchObject({
      unit: 'kq',
      position: 5,
      translations: { az: { name: 'Çəki' }, en: { name: 'Weight' } },
    });
  });
});

describe('patchBody and dirty', () => {
  it('is null when nothing changed', () => {
    expect(patchBody(draftFromAttribute(attribute), attribute)).toBeNull();
    expect(attributeDirty(draftFromAttribute(attribute), attribute)).toBe(false);
  });

  it('sends only the changed fields', () => {
    const draft = { ...draftFromAttribute(attribute), position: '9', name: 'Ölçü 2' };
    expect(patchBody(draft, attribute)).toEqual({
      position: 9,
      translations: { az: { name: 'Ölçü 2' } },
    });
  });

  it('removes English with null and clears the unit when leaving number', () => {
    const num: AttributeDto = { ...attribute, type: 'number', unit: 'kq', isVariantAxis: false };
    const draft = { ...applyType(draftFromAttribute(num), 'boolean').draft, enRemoved: true };
    expect(patchBody(draft, num)).toEqual({
      type: 'boolean',
      unit: null,
      translations: { en: null },
    });
  });

  it('treats an emptied English name as removal', () => {
    const draft = { ...draftFromAttribute(attribute), enName: '' };
    expect(patchBody(draft, attribute)).toEqual({ translations: { en: null } });
  });

  it('detects dirty on a new attribute', () => {
    expect(attributeDirty(EMPTY_ATTRIBUTE_DRAFT, null)).toBe(false);
    expect(attributeDirty({ ...EMPTY_ATTRIBUTE_DRAFT, code: 'a' }, null)).toBe(true);
    expect(attributeDirty({ ...EMPTY_ATTRIBUTE_DRAFT, isDiscovery: true }, null)).toBe(true);
  });
});

describe('dropApplied', () => {
  it('drops fields the server already has after a 412', () => {
    const server = { ...attribute, position: 9 };
    const mine = { position: 9, isDiscovery: true };
    expect(dropApplied(mine, server)).toEqual({ isDiscovery: true });
    expect(dropApplied({ position: 9 }, server)).toBeNull();
  });

  it('compares translations by value', () => {
    const server = { ...attribute, translations: { az: { name: 'Yeni' }, en: null } };
    expect(dropApplied({ translations: { az: { name: 'Yeni' }, en: null } }, server)).toBeNull();
    expect(dropApplied({ translations: { az: { name: 'Mən' } } }, server)).toEqual({
      translations: { az: { name: 'Mən' } },
    });
  });
});

describe('serverFieldErrors', () => {
  it('maps code-taken and in-use to the right field', () => {
    const none = { type: false, axis: false };
    expect(serverFieldErrors(failure(409, 'conflict', { code: 'code-taken' }), none)).toEqual({
      code: 'codeTaken',
    });
    expect(
      serverFieldErrors(failure(409, 'conflict', { type: 'in-use' }), { type: true, axis: false }),
    ).toEqual({ type: 'typeInUse' });
    expect(
      serverFieldErrors(failure(409, 'conflict', { type: 'in-use' }), { type: false, axis: true }),
    ).toEqual({ isVariantAxis: 'axisInUse' });
  });

  it('maps type-rule 422 codes to the checkbox they belong to', () => {
    const none = { type: false, axis: false };
    const errors = serverFieldErrors(
      failure(422, 'validation', {
        isFilterable: 'text-not-filterable',
        isVariantAxis: 'axis-requires-single-select',
        unit: 'unit-requires-number',
        type: 'has-options',
      }),
      none,
    );
    expect(errors).toEqual({
      isFilterable: 'textNotFilterable',
      isVariantAxis: 'axisRequiresSingle',
      unit: 'unitRequiresNumber',
      type: 'typeHasOptions',
    });
  });

  it('recognises in-use on delete', () => {
    expect(isInUse(failure(409, 'conflict', { id: 'in-use' }))).toBe(true);
    expect(isInUse(failure(409, 'conflict', { code: 'code-taken' }))).toBe(false);
  });
});
