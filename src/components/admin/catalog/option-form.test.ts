import { describe, expect, it } from 'vitest';
import type { AttributeOptionDto } from '@/contracts/catalog-attributes';
import {
  createOptionBody,
  draftFromOption,
  optionDirty,
  patchOptionBody,
  serverOptionErrors,
  validateOption,
  withCode,
  withLabel,
} from './option-form';

const saved: AttributeOptionDto = {
  id: 'o1',
  code: 'qirmizi',
  position: 0,
  translations: { az: { label: 'Qırmızı' }, en: { label: 'Red' } },
};

describe('option-form', () => {
  it('prefills the code from the label until the code is edited', () => {
    let d = withLabel(draftFromOption(null), 'Şirin Çay');
    expect(d.code).toBe('sirin-cay');
    d = withCode(d, 'custom');
    d = withLabel(d, 'Başqa');
    expect(d.code).toBe('custom');
  });

  it('never re-suggests the code in edit mode', () => {
    expect(withLabel(draftFromOption(saved), 'Yeni').code).toBe('qirmizi');
  });

  it('validates label and code', () => {
    expect(validateOption(draftFromOption(null))).toEqual({
      label: 'empty',
      code: 'optionCodePattern',
    });
    expect(
      validateOption({ ...draftFromOption(null), label: 'a'.repeat(81), code: 'a' }).label,
    ).toBe('tooLong');
    expect(validateOption({ ...draftFromOption(null), label: 'a', code: 'A b' }).code).toBe(
      'optionCodePattern',
    );
    expect(validateOption(draftFromOption(saved))).toEqual({});
  });

  it('builds the create body with an optional English label', () => {
    const d = { ...withLabel(draftFromOption(null), 'Mavi'), enLabel: ' Blue ' };
    expect(createOptionBody(d)).toEqual({
      code: 'mavi',
      translations: { az: { label: 'Mavi' }, en: { label: 'Blue' } },
    });
    expect(createOptionBody({ ...d, enLabel: '' }).translations).toEqual({ az: { label: 'Mavi' } });
  });

  it('patches only changed fields and removes English with null', () => {
    const d = draftFromOption(saved);
    expect(patchOptionBody(d, saved)).toBeNull();
    expect(patchOptionBody({ ...d, code: 'red' }, saved)).toEqual({ code: 'red' });
    expect(patchOptionBody({ ...d, label: 'Al' }, saved)).toEqual({
      translations: { az: { label: 'Al' } },
    });
    expect(patchOptionBody({ ...d, enRemoved: true }, saved)).toEqual({
      translations: { en: null },
    });
    expect(patchOptionBody({ ...d, enLabel: '' }, saved)).toEqual({ translations: { en: null } });
  });

  it('tracks dirty state for create and edit', () => {
    expect(optionDirty(draftFromOption(null), null)).toBe(false);
    expect(optionDirty(withLabel(draftFromOption(null), 'x'), null)).toBe(true);
    expect(optionDirty(draftFromOption(saved), saved)).toBe(false);
    expect(optionDirty({ ...draftFromOption(saved), code: 'x' }, saved)).toBe(true);
  });

  it('maps server errors', () => {
    const fail = (status: number, fields: Record<string, string>) => ({
      ok: false as const,
      status,
      slug: 'x',
      fields,
    });
    expect(serverOptionErrors(fail(409, { code: 'code-taken' }))).toEqual({ code: 'codeTaken' });
    expect(serverOptionErrors(fail(422, { label: 'too_long' }))).toEqual({ label: 'tooLong' });
    expect(serverOptionErrors(fail(500, {}))).toEqual({});
  });
});
