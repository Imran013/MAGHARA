import { describe, expect, it } from 'vitest';
import type { PublicProductDetail, PublicVariant } from '@/contracts/catalog-public';
import { productJsonLd, specValue, toDecimal, toProductModel } from './product-model';

const money = (amountMinor: number) => ({ amountMinor, currency: 'AZN' as const });
const variant = (id: string, price: number, inStock: boolean, label?: string): PublicVariant => ({
  id,
  sku: `SKU-${id}`,
  price: money(price),
  compareAt: id === 'a' ? money(9000) : null,
  available: inStock ? 3 : 0,
  inStock,
  options: label
    ? [{ attribute: { code: 'size', name: 'Ölçü' }, option: { code: label, label } }]
    : [],
});

const product = (variants: PublicVariant[]): PublicProductDetail => ({
  id: 'p1',
  slug: 'kisə',
  kind: 'standard',
  name: 'Kisə',
  description: 'Bir.\n\nİki.',
  seoTitle: null,
  seoDescription: null,
  brand: { slug: 'b', name: 'Brend' },
  breadcrumb: [
    { slug: 'a', name: 'A' },
    { slug: 'b', name: 'B' },
  ],
  media: [],
  variants,
  attributes: [],
  priceFrom: money(5000),
  priceTo: money(7000),
  inStock: true,
  boxEligible: false,
  soldSeparately: true,
  ageRestricted: false,
  defaultVariantId: 'b',
  contentLocale: 'az',
  alternates: { az: '/mehsul/kisə', en: null },
});

const opts = {
  fmt: (m: { amountMinor: number }) => `${m.amountMinor / 100} ₼`,
  catalogBase: '/kataloq',
  homeCrumb: { name: 'Ana', href: '/' },
  catalogCrumb: { name: 'Hədiyyələr', href: '/kataloq' },
  yes: 'Bəli',
  no: 'Xeyr',
};

describe('product model', () => {
  const p = product([variant('a', 5000, false, '40'), variant('b', 7000, true, '42')]);
  const m = toProductModel(p, opts);

  it('starts on the default variant and flags sale and stock per variant', () => {
    expect(m.initialVariantId).toBe('b');
    expect(m.variants[0]).toMatchObject({ compareAt: '90 ₼', available: false, label: '40' });
    expect(m.variants[1]).toMatchObject({ compareAt: null, available: true });
    expect(m.showVariants).toBe(true);
    expect(m.variantLegend).toBe('Ölçü');
  });

  it('builds breadcrumb hrefs from the category path and splits paragraphs', () => {
    expect(m.crumbs.map((c) => c.href)).toEqual(['/', '/kataloq', '/kataloq/a', '/kataloq/a/b']);
    expect(m.paragraphs).toEqual(['Bir.', 'İki.']);
  });

  it('hides the selector for a single variant without options', () => {
    const single = toProductModel(product([variant('b', 7000, true)]), opts);
    expect(single.showVariants).toBe(false);
    expect(single.variantLegend).toBeNull();
  });

  it('emits AZN Offers with availability and a BreadcrumbList', () => {
    const [prod, crumbs] = productJsonLd(p, m, {
      url: 'https://x.az/mehsul/kis%C9%99',
      absolute: (s) => `https://x.az${s}`,
    }) as [{ offers: { price: string; priceCurrency: string; availability: string }[] }, unknown];
    expect(prod.offers.map((o) => [o.price, o.priceCurrency, o.availability])).toEqual([
      ['50.00', 'AZN', 'https://schema.org/OutOfStock'],
      ['70.00', 'AZN', 'https://schema.org/InStock'],
    ]);
    expect(JSON.stringify(crumbs)).toContain('BreadcrumbList');
    expect(toDecimal(1990)).toBe('19.90');
  });

  it('formats attribute values', () => {
    expect(
      specValue({ code: 'x', name: 'x', type: 'boolean', boolean: true }, 'Bəli', 'Xeyr'),
    ).toBe('Bəli');
    expect(
      specValue({ code: 'x', name: 'x', type: 'text', text: '  ' }, 'Bəli', 'Xeyr'),
    ).toBeNull();
  });
});
