import { describe, expect, it } from 'vitest';
import type { GiftBoxDto } from '@/lib/giftboxes/contract';
import {
  boxPublishRequirements,
  createBoxBody,
  draftFromBox,
  giftBoxDirty,
  parseQuantity,
  patchBoxBody,
  validateBox,
  type GiftBoxDraft,
} from './giftbox-form';

const VARIANT = '11111111-1111-4111-8111-111111111111';
const PACKAGING = '22222222-2222-4222-8222-222222222222';

function box(overrides: Partial<GiftBoxDto> = {}): GiftBoxDto {
  return {
    id: 'b1',
    kind: 'gift_box',
    status: 'draft',
    primaryCategoryId: null,
    categoryIds: [],
    brandId: null,
    boxEligible: false,
    soldSeparately: true,
    featured: false,
    publishedAt: null,
    priceFromMinor: 5000,
    priceToMinor: 5000,
    translations: {
      az: { name: 'Qutu', slug: 'qutu', description: null, seoTitle: null, seoDescription: null },
      en: null,
    },
    media: [],
    attributeValues: [],
    variants: [
      {
        id: 'v1',
        productId: 'b1',
        sku: 'BOX-1',
        priceMinor: 5000,
        compareAtMinor: null,
        weightG: null,
        position: 0,
        status: 'active',
        axisValues: {},
        inventory: null,
        version: 1,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
    effective: { isRestricted: false, salesEnabled: true },
    version: 3,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    composition: {
      packaging: { id: PACKAGING, sku: 'PK', status: 'active', name: 'Qab', available: 4 },
      components: [
        {
          id: 'c1',
          variantId: VARIANT,
          productId: 'p1',
          sku: 'S-1',
          name: 'Şokolad',
          productStatus: 'published',
          quantity: 2,
          available: 10,
        },
      ],
    },
    availableUnits: 4,
    ...overrides,
  } as GiftBoxDto;
}

describe('draft and dirty', () => {
  it('maps the box price, packaging and components', () => {
    const draft = draftFromBox(box());
    expect(draft.sku).toBe('BOX-1');
    expect(draft.price).toBe('50,00');
    expect(draft.packagingOptionId).toBe(PACKAGING);
    expect(draft.components.map((c) => [c.variantId, c.quantity])).toEqual([[VARIANT, '2']]);
  });

  it('is clean until a real field changes; display fields do not count', () => {
    const base = box();
    const draft = draftFromBox(base);
    expect(giftBoxDirty(draft, base)).toBe(false);
    expect(
      giftBoxDirty({ ...draft, components: [{ ...draft.components[0]!, name: 'Başqa' }] }, base),
    ).toBe(false);
    expect(
      giftBoxDirty({ ...draft, components: [{ ...draft.components[0]!, quantity: '3' }] }, base),
    ).toBe(true);
  });
});

describe('validateBox', () => {
  it('requires sku, price and packaging on an empty draft', () => {
    const { product, box: errors } = validateBox(draftFromBox(null));
    expect(product['az.name']).toBe('empty');
    expect(errors).toMatchObject({
      sku: 'skuEmpty',
      price: 'priceEmpty',
      packagingOptionId: 'packagingRequired',
    });
  });

  it('flags a bad quantity per component and accepts 1..100', () => {
    const draft = draftFromBox(box());
    const bad = { ...draft, components: [{ ...draft.components[0]!, quantity: '0' }] };
    expect(validateBox(bad).box[`qty:${VARIANT}`]).toBe('quantity');
    expect(parseQuantity('100')).toBe(100);
    expect(parseQuantity('101')).toBeNull();
    expect(parseQuantity('1,5')).toBeNull();
  });
});

describe('bodies', () => {
  it('create body has no product-only flags and carries composition', () => {
    const draft: GiftBoxDraft = {
      ...draftFromBox(null),
      sku: ' BOX-2 ',
      price: '12,5',
      packagingOptionId: PACKAGING,
      components: [
        {
          variantId: VARIANT,
          quantity: '3',
          sku: 'S',
          name: 'N',
          productStatus: 'published',
          available: 1,
        },
      ],
      az: { name: 'Yeni', slug: '', description: '', seoTitle: '', seoDescription: '' },
    };
    const body = createBoxBody(draft) as unknown as Record<string, unknown>;
    expect(body).toMatchObject({
      sku: 'BOX-2',
      priceMinor: 1250,
      packagingOptionId: PACKAGING,
      components: [{ variantId: VARIANT, quantity: 3 }],
    });
    expect(body).not.toHaveProperty('boxEligible');
    expect(body).not.toHaveProperty('soldSeparately');
  });

  it('patch sends only changed keys and null when nothing changed', () => {
    const base = box();
    const draft = draftFromBox(base);
    expect(patchBoxBody(draft, base)).toBeNull();
    expect(patchBoxBody({ ...draft, price: '60' }, base)).toEqual({ priceMinor: 6000 });
    const more = { ...draft, components: [{ ...draft.components[0]!, quantity: '5' }] };
    expect(patchBoxBody(more, base)).toEqual({
      components: [{ variantId: VARIANT, quantity: 5 }],
    });
  });
});

describe('boxPublishRequirements', () => {
  it('maps the three box reasons to their sections', () => {
    expect(boxPublishRequirements({ components: 'components-required' })).toEqual([
      { key: 'componentsRequired', targetId: 'box-components-title' },
    ]);
    expect(boxPublishRequirements({ packaging: 'packaging-not-active' })[0]).toEqual({
      key: 'packagingNotActive',
      targetId: 'box-packaging',
    });
    expect(boxPublishRequirements({ components: 'component-not-published' })[0]?.key).toBe(
      'componentNotPublished',
    );
  });

  it('keeps the shared product reasons and points them at the box fields', () => {
    const items = boxPublishRequirements({ primaryCategoryId: 'required', media: 'required' });
    expect(items).toEqual([
      { key: 'primaryCategory', targetId: 'box-primary' },
      { key: 'media', targetId: 'sec-media-title' },
    ]);
  });
});
