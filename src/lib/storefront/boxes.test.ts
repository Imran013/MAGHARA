import { describe, expect, it } from 'vitest';
import type { PublicBoxDetail, PublicBoxItem } from '@/contracts/storefront-boxes';
import { boxJsonLd, parseBoxPages, toBoxCard, toBoxModel } from './boxes';

const fmt = (m: { amountMinor: number }) => `${(m.amountMinor / 100).toFixed(2)} ₼`;
const money = (amountMinor: number) => ({ amountMinor, currency: 'AZN' as const });

const item = (over: Partial<PublicBoxItem> = {}): PublicBoxItem => ({
  id: 'b1',
  slug: 'yol-qutusu',
  name: 'Yol qutusu',
  price: money(12900),
  compareAt: null,
  image: null,
  ageRestricted: false,
  availableUnits: 5,
  available: true,
  unavailableReason: null,
  itemCount: 4,
  defaultVariantId: 'v1',
  contentLocale: 'az',
  ...over,
});

const detail = (over: Partial<PublicBoxDetail> = {}): PublicBoxDetail => ({
  ...item(),
  description: 'Bir.\n\nİki.',
  seoTitle: null,
  seoDescription: null,
  breadcrumb: [],
  media: [],
  packaging: { name: 'Kraft qutu', image: null },
  components: [
    { productSlug: 'kise', name: 'Kisə', quantity: 2, image: null, available: true },
    { productSlug: 'qayis', name: 'Qayış', quantity: 1, image: null, available: false },
  ],
  ...over,
});

const opts = {
  fmt,
  productBase: '/mehsul',
  homeCrumb: { name: 'Ana', href: '/' },
  boxesCrumb: { name: 'Qutular', href: '/hediyye-qutulari' },
};

describe('parseBoxPages', () => {
  it('defaults to 1 and clamps hand-edited values', () => {
    expect(parseBoxPages(undefined)).toBe(1);
    expect(parseBoxPages('abc')).toBe(1);
    expect(parseBoxPages(['2', '3'])).toBe(1);
    expect(parseBoxPages('0')).toBe(1);
    expect(parseBoxPages('3')).toBe(3);
    expect(parseBoxPages('999')).toBe(20);
  });
});

describe('toBoxCard', () => {
  it('links to the detail page, shows contents and flags unavailable boxes', () => {
    const c = toBoxCard(item({ available: false, unavailableReason: 'stock' }), {
      fmt,
      base: '/hediyye-qutulari',
      itemsLabel: (n) => `${n} məhsul`,
    });
    expect(c.href).toBe('/hediyye-qutulari/yol-qutusu');
    expect(c.brand).toBe('4 məhsul');
    expect(c.inStock).toBe(false);
    expect(c.price).toBe('129.00 ₼');
  });
});

describe('toBoxModel and boxJsonLd', () => {
  it('maps components, packaging, text reason and offer availability', () => {
    const b = detail({ available: false, unavailableReason: 'component', availableUnits: 0 });
    const m = toBoxModel(b, opts);
    expect(m.paragraphs).toEqual(['Bir.', 'İki.']);
    expect(m.reason).toBe('component');
    expect(m.lowUnits).toBeNull();
    expect(m.components[0]).toMatchObject({ href: '/mehsul/kise', quantity: 2 });
    expect(m.components[1]?.available).toBe(false);
    const [product, crumbs] = boxJsonLd(b, m, {
      url: 'https://x/y',
      absolute: (p) => `https://x${p}`,
    }) as {
      offers?: { availability: string; priceCurrency: string; price: string };
      itemListElement?: unknown[];
    }[];
    expect(product?.offers).toMatchObject({
      availability: 'https://schema.org/OutOfStock',
      priceCurrency: 'AZN',
      price: '129.00',
    });
    expect(crumbs?.itemListElement).toHaveLength(3);
  });

  it('shows the low-units note only for few available boxes and the sale price', () => {
    expect(toBoxModel(detail({ availableUnits: 2 }), opts).lowUnits).toBe(2);
    expect(toBoxModel(detail({ availableUnits: 9 }), opts).lowUnits).toBeNull();
    expect(toBoxModel(detail({ compareAt: money(15900) }), opts).compareAt).toBe('159.00 ₼');
  });
});
