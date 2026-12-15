import { describe, expect, it } from 'vitest';
import type { AttributeDto } from '@/contracts/catalog-attributes';
import type { ProductDto } from '@/contracts/catalog-products';
import type { CategoryDto } from '@/contracts/catalog-taxonomy';
import {
  attributeBody,
  createBody,
  draftFromProduct,
  effectiveCategoryIds,
  keepStillNeeded,
  liftsRestriction,
  parseAttributeNumber,
  patchBody,
  serverFieldErrors,
  toggleCategory,
  validateProduct,
  withPrimary,
  EMPTY_ATTR,
  type AttrDraft,
} from './product-form';

const uuid = (n: number) => `0197a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, '0')}`;
const CAT_A = uuid(1);
const CAT_B = uuid(2);
const CAT_C = uuid(3);

const product: ProductDto = {
  id: uuid(100),
  kind: 'standard',
  status: 'draft',
  primaryCategoryId: CAT_A,
  categoryIds: [CAT_A, CAT_B],
  brandId: null,
  boxEligible: false,
  soldSeparately: true,
  featured: false,
  publishedAt: null,
  priceFromMinor: null,
  priceToMinor: null,
  translations: {
    az: {
      name: 'Şərab',
      slug: 'serab',
      description: 'Təsvir',
      seoTitle: null,
      seoDescription: null,
    },
    en: null,
  },
  media: [
    { mediaId: uuid(51), position: 1 },
    { mediaId: uuid(50), position: 0 },
  ],
  attributeValues: [],
  variants: [],
  effective: { isRestricted: true, salesEnabled: false },
  version: 3,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function attribute(id: number, type: AttributeDto['type'], extra: Partial<AttributeDto> = {}) {
  return {
    id: uuid(id),
    code: `a${id}`,
    type,
    unit: null,
    isFilterable: false,
    isDiscovery: false,
    showOnPdp: true,
    isVariantAxis: false,
    position: id,
    translations: { az: { name: `A${id}` }, en: null },
    options: [],
    version: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...extra,
  } satisfies AttributeDto;
}

const single = attribute(11, 'single_select');
const multi = attribute(12, 'multi_select');
const num = attribute(13, 'number', { unit: 'ml' });
const bool = attribute(14, 'boolean');
const text = attribute(15, 'text');
const axis = attribute(16, 'single_select', { isVariantAxis: true });
const ALL = [single, multi, num, bool, text, axis];

const attr = (patch: Partial<AttrDraft>): AttrDraft => ({ ...EMPTY_ATTR, optionIds: [], ...patch });

describe('patchBody', () => {
  it('is null for an untouched draft', () => {
    expect(patchBody(draftFromProduct(product), product, ALL)).toBeNull();
  });

  it('sends only changed keys; cleared optionals become null', () => {
    const draft = draftFromProduct(product);
    draft.az.name = '  Yeni ad ';
    draft.az.description = '';
    draft.featured = true;
    expect(patchBody(draft, product)).toEqual({
      featured: true,
      translations: { az: { name: 'Yeni ad', description: null } },
    });
  });

  it('never sends a cleared name or slug', () => {
    const draft = draftFromProduct(product);
    draft.az.slug = '';
    draft.az.name = '';
    expect(patchBody(draft, product)).toBeNull();
  });

  it('sends the full categoryIds when one is added, primary first', () => {
    const draft = toggleCategory(draftFromProduct(product), CAT_C, true);
    expect(patchBody(draft, product)).toEqual({ categoryIds: [CAT_A, CAT_B, CAT_C] });
  });

  it('sends the full list when a category is removed', () => {
    const draft = toggleCategory(draftFromProduct(product), CAT_B, false);
    expect(patchBody(draft, product)).toEqual({ categoryIds: [CAT_A] });
  });

  it('keeps categoryIds out of the patch when only the order of the set differs', () => {
    const draft = draftFromProduct({ ...product, categoryIds: [CAT_B, CAT_A] });
    expect(patchBody(draft, product)).toBeNull();
  });

  it('auto-includes a new primary category in categoryIds', () => {
    const draft = withPrimary(draftFromProduct(product), CAT_C);
    expect(patchBody(draft, product)).toEqual({
      primaryCategoryId: CAT_C,
      categoryIds: [CAT_C, CAT_B],
    });
  });

  it('removes the old primary from categoryIds only when it is unchecked afterwards', () => {
    const next = withPrimary(draftFromProduct(product), CAT_B);
    expect(effectiveCategoryIds(next)).toEqual([CAT_B]);
    expect(patchBody(next, product)).toEqual({ primaryCategoryId: CAT_B, categoryIds: [CAT_B] });
  });

  it('sends primaryCategoryId null when cleared', () => {
    const draft = withPrimary(draftFromProduct(product), '');
    expect(patchBody(draft, product)).toEqual({ primaryCategoryId: null, categoryIds: [CAT_B] });
  });

  it('sends the full media order only when it changed', () => {
    const draft = draftFromProduct(product);
    expect(draft.media).toEqual([uuid(50), uuid(51)]);
    draft.media = [uuid(51), uuid(50)];
    expect(patchBody(draft, product)).toEqual({ media: [uuid(51), uuid(50)] });
  });

  it('creates an English translation with a name and removes it with null', () => {
    const draft = draftFromProduct(product);
    draft.en.name = 'Wine';
    expect(patchBody(draft, product)).toEqual({ translations: { en: { name: 'Wine' } } });
    const withEn: ProductDto = {
      ...product,
      translations: {
        ...product.translations,
        en: { name: 'Wine', slug: 'wine', description: null, seoTitle: null, seoDescription: null },
      },
    };
    const removed = { ...draftFromProduct(withEn), enRemoved: true };
    expect(patchBody(removed, withEn)).toEqual({ translations: { en: null } });
  });

  it('sends brandId null for "Brendsiz"', () => {
    const base = { ...product, brandId: uuid(60) };
    const draft = { ...draftFromProduct(base), brandId: '' };
    expect(patchBody(draft, base)).toEqual({ brandId: null });
  });
});

describe('attributeBody (all five types)', () => {
  it('single_select sends one option id; empty sends null', () => {
    expect(attributeBody('single_select', attr({ optionIds: [uuid(70)] }))).toEqual({
      ok: true,
      value: { optionIds: [uuid(70)] },
    });
    expect(attributeBody('single_select', attr({}))).toEqual({ ok: true, value: null });
  });

  it('multi_select sends the ids (1-50); none checked sends null', () => {
    expect(attributeBody('multi_select', attr({ optionIds: [uuid(70), uuid(71)] }))).toEqual({
      ok: true,
      value: { optionIds: [uuid(70), uuid(71)] },
    });
    expect(attributeBody('multi_select', attr({}))).toEqual({ ok: true, value: null });
    const many = Array.from({ length: 51 }, (_, i) => uuid(200 + i));
    expect(attributeBody('multi_select', attr({ optionIds: many }))).toEqual({
      ok: false,
      error: 'attributeTooMany',
    });
  });

  it('number accepts a decimal comma, rejects junk and values beyond 1e12', () => {
    expect(attributeBody('number', attr({ number: '12,5' }))).toEqual({
      ok: true,
      value: { number: 12.5 },
    });
    expect(attributeBody('number', attr({ number: '' }))).toEqual({ ok: true, value: null });
    expect(attributeBody('number', attr({ number: '1e3' }))).toEqual({
      ok: false,
      error: 'attributeNumber',
    });
    expect(attributeBody('number', attr({ number: '1000000000001' }))).toEqual({
      ok: false,
      error: 'attributeNumber',
    });
    expect(parseAttributeNumber('-3')).toEqual({ ok: true, value: -3 });
    expect(parseAttributeNumber('1.2.3').ok).toBe(false);
  });

  it('boolean is three-state', () => {
    expect(attributeBody('boolean', attr({ boolean: 'true' }))).toEqual({
      ok: true,
      value: { boolean: true },
    });
    expect(attributeBody('boolean', attr({ boolean: 'false' }))).toEqual({
      ok: true,
      value: { boolean: false },
    });
    expect(attributeBody('boolean', attr({ boolean: '' }))).toEqual({ ok: true, value: null });
  });

  it('text needs az; en is optional; both empty removes', () => {
    expect(attributeBody('text', attr({ textAz: ' Qırmızı ', textEn: 'Red' }))).toEqual({
      ok: true,
      value: { text: { az: 'Qırmızı', en: 'Red' } },
    });
    expect(attributeBody('text', attr({ textAz: 'Qırmızı' }))).toEqual({
      ok: true,
      value: { text: { az: 'Qırmızı' } },
    });
    expect(attributeBody('text', attr({ textEn: 'Red' }))).toEqual({
      ok: false,
      error: 'attributeTextAz',
    });
    expect(attributeBody('text', attr({}))).toEqual({ ok: true, value: null });
  });
});

describe('attribute values in the patch', () => {
  it('sends changed keys only and null to remove a saved value', () => {
    const base: ProductDto = {
      ...product,
      attributeValues: [
        {
          attributeId: bool.id,
          type: 'boolean',
          optionIds: [],
          number: null,
          boolean: true,
          text: null,
        },
        {
          attributeId: num.id,
          type: 'number',
          optionIds: [],
          number: 5,
          boolean: null,
          text: null,
        },
      ],
    };
    const draft = draftFromProduct(base);
    draft.attributes[bool.id] = attr({ boolean: '' }); // removed
    draft.attributes[num.id] = attr({ number: '5' }); // same as saved: not sent
    draft.attributes[text.id] = attr({ textAz: 'Yeni' });
    expect(patchBody(draft, base, ALL)).toEqual({
      attributeValues: { [bool.id]: null, [text.id]: { text: { az: 'Yeni' } } },
    });
  });

  it('treats the same option set in another order as unchanged', () => {
    const base: ProductDto = {
      ...product,
      attributeValues: [
        {
          attributeId: multi.id,
          type: 'multi_select',
          optionIds: [uuid(71), uuid(70)],
          number: null,
          boolean: null,
          text: null,
        },
      ],
    };
    const draft = draftFromProduct(base);
    draft.attributes[multi.id] = attr({ optionIds: [uuid(70), uuid(71)] });
    expect(patchBody(draft, base, ALL)).toBeNull();
  });

  it('never sends variant-axis attributes', () => {
    const draft = draftFromProduct(product);
    draft.attributes[axis.id] = attr({ optionIds: [uuid(80)] });
    expect(patchBody(draft, product, ALL)).toBeNull();
  });

  it('rejects more than 100 changed keys', () => {
    const many = Array.from({ length: 101 }, (_, i) => attribute(300 + i, 'boolean'));
    const draft = draftFromProduct(product);
    for (const a of many) draft.attributes[a.id] = attr({ boolean: 'true' });
    expect(validateProduct(draft, many, product).attributeValues).toBe('attributesTooMany');
    const ok = many.slice(0, 100);
    const draft100 = draftFromProduct(product);
    for (const a of ok) draft100.attributes[a.id] = attr({ boolean: 'true' });
    expect(validateProduct(draft100, ok, product).attributeValues).toBeUndefined();
  });

  it('reports a per-attribute error for invalid input', () => {
    const draft = draftFromProduct(product);
    draft.attributes[num.id] = attr({ number: 'abc' });
    expect(validateProduct(draft, ALL, product)[`attr:${num.id}`]).toBe('attributeNumber');
  });
});

describe('category limits', () => {
  it('refuses a 21st category and flags it in validation', () => {
    let draft = { ...draftFromProduct(null), primaryCategoryId: uuid(400) };
    for (let i = 1; i < 20; i += 1) draft = toggleCategory(draft, uuid(400 + i), true);
    expect(effectiveCategoryIds(draft)).toHaveLength(20);
    expect(toggleCategory(draft, uuid(999), true)).toBe(draft);
    const over = { ...draft, otherCategoryIds: [...draft.otherCategoryIds, uuid(999)] };
    draft.az.name = 'X';
    over.az.name = 'X';
    expect(validateProduct(over).categoryIds).toBe('categoriesTooMany');
    expect(validateProduct(draft).categoryIds).toBeUndefined();
  });

  it('ignores toggling the primary category itself', () => {
    const draft = draftFromProduct(product);
    expect(toggleCategory(draft, CAT_A, false)).toBe(draft);
  });
});

describe('createBody', () => {
  it('requires az name and omits empty optionals, auto-including the primary category', () => {
    const draft = draftFromProduct(null);
    expect(validateProduct(draft)['az.name']).toBe('empty');
    draft.az.name = ' Şərab ';
    draft.primaryCategoryId = CAT_A;
    draft.otherCategoryIds = [CAT_B];
    expect(createBody(draft)).toEqual({
      translations: { az: { name: 'Şərab' } },
      categoryIds: [CAT_A, CAT_B],
      primaryCategoryId: CAT_A,
      boxEligible: false,
      soldSeparately: true,
      featured: false,
    });
  });

  it('adds English only when typed and the brand when chosen', () => {
    const draft = draftFromProduct(null);
    draft.az.name = 'A';
    draft.az.slug = 'a';
    draft.en.name = 'A en';
    draft.brandId = uuid(60);
    const body = createBody(draft);
    expect(body.translations).toEqual({ az: { name: 'A', slug: 'a' }, en: { name: 'A en' } });
    expect(body.brandId).toBe(uuid(60));
  });

  it('flags an English slug without an English name', () => {
    const draft = draftFromProduct(null);
    draft.az.name = 'A';
    draft.en.slug = 'x';
    expect(validateProduct(draft)['en.name']).toBe('enNameRequired');
  });
});

describe('serverFieldErrors', () => {
  const failure = (status: number, fields: Record<string, string>) => ({
    ok: false as const,
    status,
    slug: status === 422 ? 'validation' : 'conflict',
    fields,
  });

  it('maps a slug conflict to the locale that was edited', () => {
    const draft = draftFromProduct(product);
    draft.az.slug = 'yeni';
    expect(serverFieldErrors(failure(409, { slug: 'slug-taken' }), draft, product)).toEqual({
      'az.slug': 'slugTaken',
    });
  });

  it('shows the locked-slug text on a published product', () => {
    const published = { ...product, status: 'published' as const };
    const errors = serverFieldErrors(
      failure(422, { slug: 'immutable' }),
      draftFromProduct(published),
      published,
    );
    expect(errors['az.slug']).toBe('slugLocked');
  });

  it('maps a value pointer to the attribute row and too_many to the summary', () => {
    const errors = serverFieldErrors(
      failure(422, { [num.id]: 'invalid', attributeValues: 'too_many' }),
      draftFromProduct(product),
      product,
      ALL,
    );
    expect(errors[`attr:${num.id}`]).toBe('attributeInvalid');
    expect(errors.attributeValues).toBe('attributesTooMany');
  });
});

describe('liftsRestriction', () => {
  const category = (id: string, restricted: boolean) =>
    ({ id, effective: { isRestricted: restricted, salesEnabled: false } }) as CategoryDto;
  const cats = [category(CAT_A, true), category(CAT_B, false), category(CAT_C, false)];

  it('warns when the last restricted category is removed', () => {
    const draft = withPrimary(draftFromProduct(product), CAT_B);
    expect(liftsRestriction(draft, product, cats)).toBe(true);
  });

  it('does not warn while a restricted category stays, or on create', () => {
    expect(liftsRestriction(draftFromProduct(product), product, cats)).toBe(false);
    expect(liftsRestriction(draftFromProduct(null), null, cats)).toBe(false);
  });

  it('does not warn when the product is not restricted or the tree is missing', () => {
    const open = { ...product, effective: { isRestricted: false, salesEnabled: true } };
    expect(liftsRestriction(withPrimary(draftFromProduct(open), CAT_B), open, cats)).toBe(false);
    expect(liftsRestriction(draftFromProduct(product), product, [])).toBe(false);
  });
});

describe('keepStillNeeded', () => {
  it('keeps replace-sets whole and drops keys the server copy already has', () => {
    const mine = {
      featured: true,
      categoryIds: [CAT_A],
      attributeValues: { a: { boolean: true } },
    };
    const still = { categoryIds: [CAT_A, CAT_B] };
    expect(keepStillNeeded(mine, still)).toEqual({ categoryIds: [CAT_A] });
    expect(keepStillNeeded(mine, null)).toBeNull();
    expect(keepStillNeeded(mine, { attributeValues: { a: { boolean: false } } })).toEqual({
      attributeValues: { a: { boolean: true } },
    });
  });
});
