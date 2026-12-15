import { describe, expect, it } from 'vitest';
import type { PackagingDto } from '@/lib/packaging/contract';
import {
  createBody,
  draftFrom,
  packagingDirty,
  patchBody,
  validatePackaging,
} from './packaging-form';

const dto: PackagingDto = {
  id: 'p1',
  sku: 'BOX-S',
  capacitySlots: 4,
  priceMinor: 1250,
  status: 'active',
  builderVisible: true,
  position: 0,
  primaryMediaId: null,
  mediaIds: [],
  translations: { az: { name: 'Kiçik qutu', description: null }, en: null },
  stock: null,
  version: 3,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

describe('validatePackaging', () => {
  it('flags every empty required field on a blank draft', () => {
    expect(Object.keys(validatePackaging(draftFrom(null))).sort()).toEqual([
      'az.name',
      'capacitySlots',
      'priceMinor',
      'sku',
    ]);
  });

  it('rejects the builder flag on a non-active option and an English text without a name', () => {
    const draft = {
      ...draftFrom(dto),
      status: 'draft' as const,
      en: { name: '', description: 'x' },
    };
    const errors = validatePackaging(draft);
    expect(errors.builderVisible).toBe('builderNeedsActive');
    expect(errors['en.name']).toBe('enNameRequired');
  });

  it('accepts a valid saved row', () => {
    expect(validatePackaging(draftFrom(dto))).toEqual({});
  });
});

describe('bodies', () => {
  it('builds a create body and drops the builder flag unless active', () => {
    const draft = {
      ...draftFrom(null),
      sku: ' BOX-M ',
      capacity: '6',
      price: '12,5',
      builderVisible: true,
      az: { name: ' Orta ', description: '' },
    };
    expect(createBody(draft)).toEqual({
      sku: 'BOX-M',
      capacitySlots: 6,
      priceMinor: 1250,
      status: 'draft',
      builderVisible: false,
      translations: { az: { name: 'Orta' } },
    });
  });

  it('patches only what changed and clears the builder flag when archiving', () => {
    expect(patchBody(draftFrom(dto), dto)).toBeNull();
    const archived = { ...draftFrom(dto), status: 'archived' as const };
    expect(patchBody(archived, dto)).toEqual({ status: 'archived', builderVisible: false });
    const edited = { ...draftFrom(dto), price: '20', az: { name: 'Kiçik', description: 'Təsvir' } };
    expect(patchBody(edited, dto)).toEqual({
      priceMinor: 2000,
      translations: { az: { name: 'Kiçik', description: 'Təsvir' } },
    });
  });

  it('adds and removes the English translation', () => {
    const added = { ...draftFrom(dto), en: { name: 'Small', description: '' } };
    expect(patchBody(added, dto)).toEqual({ translations: { en: { name: 'Small' } } });
    const withEn: PackagingDto = {
      ...dto,
      translations: { ...dto.translations, en: { name: 'Small', description: null } },
    };
    const removed = { ...draftFrom(withEn), enRemoved: true };
    expect(patchBody(removed, withEn)).toEqual({ translations: { en: null } });
  });

  it('tracks dirtiness against the saved row', () => {
    expect(packagingDirty(draftFrom(dto), dto)).toBe(false);
    expect(packagingDirty({ ...draftFrom(dto), sku: 'X' }, dto)).toBe(true);
    expect(packagingDirty(draftFrom(null), null)).toBe(false);
  });
});
