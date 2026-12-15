import { describe, expect, it } from 'vitest';
import type { CategoryDto } from '@/contracts/catalog-taxonomy';
import {
  categoryDirty,
  createBody,
  draftFromCategory,
  keepStillNeeded,
  patchBody,
  reducesRestriction,
  serverFieldErrors,
  validateCategory,
} from './category-form';

const base: CategoryDto = {
  id: 'c1',
  parentId: null,
  position: 0,
  status: 'draft',
  ageRestricted: true,
  restrictedSalesEnabled: false,
  effective: { isRestricted: true, salesEnabled: false },
  productCount: 3,
  translations: {
    az: {
      name: 'Şərab',
      slug: 'serab',
      description: 'Təsvir',
      seoTitle: null,
      seoDescription: null,
    },
    en: { name: 'Wine', slug: 'wine', description: null, seoTitle: null, seoDescription: null },
  },
  version: 5,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const failure = (status: number, slug: string, fields: Record<string, string>) => ({
  ok: false as const,
  status,
  slug,
  fields,
});

describe('patchBody', () => {
  it('is null for an untouched draft', () => {
    expect(patchBody(draftFromCategory(base), base)).toBeNull();
  });

  it('sends only changed fields; cleared optionals become null', () => {
    const draft = draftFromCategory(base);
    draft.az.description = '';
    draft.az.name = '  Yeni ad ';
    draft.status = 'published';
    expect(patchBody(draft, base)).toEqual({
      status: 'published',
      translations: { az: { name: 'Yeni ad', description: null } },
    });
  });

  it('removes English with null and creates it with a name', () => {
    const removed = draftFromCategory(base);
    removed.enRemoved = true;
    expect(patchBody(removed, base)).toEqual({ translations: { en: null } });

    const noEn = { ...base, translations: { ...base.translations, en: null } };
    const draft = draftFromCategory(noEn);
    draft.en.name = 'Beverages';
    expect(patchBody(draft, noEn)).toEqual({ translations: { en: { name: 'Beverages' } } });
  });

  it('moves to the root with parentId null', () => {
    const child = { ...base, parentId: 'p1' };
    const draft = draftFromCategory(child);
    draft.parentId = '';
    expect(patchBody(draft, child)).toEqual({ parentId: null });
  });
});

describe('createBody', () => {
  it('omits defaults and empty English', () => {
    const draft = draftFromCategory(null, 'p1');
    draft.az.name = 'Çay';
    expect(createBody(draft)).toEqual({ parentId: 'p1', translations: { az: { name: 'Çay' } } });
  });

  it('includes flags, status and English when set', () => {
    const draft = draftFromCategory(null);
    draft.az.name = 'Çay';
    draft.az.slug = 'cay';
    draft.en.name = 'Tea';
    draft.ageRestricted = true;
    draft.status = 'published';
    expect(createBody(draft)).toEqual({
      status: 'published',
      ageRestricted: true,
      translations: { az: { name: 'Çay', slug: 'cay' }, en: { name: 'Tea' } },
    });
  });
});

describe('validateCategory', () => {
  it('requires the Azerbaijani name', () => {
    expect(validateCategory(draftFromCategory(null))['az.name']).toBe('empty');
  });

  it('checks slug, limits (in code points) and English name', () => {
    const draft = draftFromCategory(null);
    draft.az.name = '😀'.repeat(120);
    draft.az.slug = 'Bad Slug';
    draft.az.seoTitle = 'x'.repeat(71);
    draft.en.description = 'only description';
    const errors = validateCategory(draft);
    expect(errors['az.name']).toBeUndefined();
    expect(errors['az.slug']).toBe('slug');
    expect(errors['az.seoTitle']).toBe('tooLong');
    expect(errors['en.name']).toBe('enNameRequired');
  });

  it('allows a line feed in a description but not in a name', () => {
    const draft = draftFromCategory(null);
    draft.az.name = 'a\nb';
    draft.az.description = 'a\nb';
    const errors = validateCategory(draft);
    expect(errors['az.name']).toBe('control');
    expect(errors['az.description']).toBeUndefined();
  });
});

describe('serverFieldErrors', () => {
  it('maps taken slug to the edited locale and invalid parent to the select', () => {
    const draft = draftFromCategory(base);
    draft.az.slug = 'yeni';
    expect(
      serverFieldErrors(failure(409, 'conflict', { slug: 'slug-taken' }), draft, base),
    ).toEqual({
      'az.slug': 'slugTaken',
    });
    expect(
      serverFieldErrors(failure(422, 'validation', { parentId: 'invalid-parent' }), draft, base),
    ).toEqual({ parentId: 'invalidParent' });
  });

  it('falls back to English when only the English slug changed', () => {
    const draft = draftFromCategory(base);
    draft.en.slug = 'other';
    expect(
      serverFieldErrors(failure(409, 'conflict', { slug: 'slug-taken' }), draft, base),
    ).toEqual({
      'en.slug': 'slugTaken',
    });
  });
});

describe('reducesRestriction', () => {
  const tree = [
    base,
    {
      ...base,
      id: 'free',
      ageRestricted: false,
      effective: { isRestricted: false, salesEnabled: false },
    },
  ];

  it('flags switching sales on and clearing the restriction', () => {
    const sales = draftFromCategory(base);
    sales.restrictedSalesEnabled = true;
    expect(reducesRestriction(sales, base, tree)).toBe(true);
    const cleared = draftFromCategory(base);
    cleared.ageRestricted = false;
    expect(reducesRestriction(cleared, base, tree)).toBe(true);
  });

  it('flags moving out of a restricted branch, not turning restriction on', () => {
    const inherited = { ...base, parentId: 'p', ageRestricted: false };
    const moved = draftFromCategory(inherited);
    moved.parentId = 'free';
    expect(reducesRestriction(moved, inherited, tree)).toBe(true);
    const stricter = draftFromCategory({
      ...base,
      ageRestricted: false,
      effective: { isRestricted: false, salesEnabled: false },
    });
    stricter.ageRestricted = true;
    expect(
      reducesRestriction(
        stricter,
        { ...base, ageRestricted: false, effective: { isRestricted: false, salesEnabled: false } },
        tree,
      ),
    ).toBe(false);
  });
});

describe('keepStillNeeded', () => {
  it('drops edits the server copy already has', () => {
    const mine = { status: 'published', translations: { az: { name: 'X', slug: 'x' } } };
    const still = { translations: { az: { name: 'X' } } };
    expect(keepStillNeeded(mine, still)).toEqual({ translations: { az: { name: 'X' } } });
  });
});

describe('categoryDirty', () => {
  it('detects edits and honours the default parent on create', () => {
    expect(categoryDirty(draftFromCategory(null, 'p'), null, 'p')).toBe(false);
    const draft = draftFromCategory(null, 'p');
    draft.az.name = 'x';
    expect(categoryDirty(draft, null, 'p')).toBe(true);
  });
});
