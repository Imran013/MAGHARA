import { describe, expect, it } from 'vitest';
import type { PublicCategoryNode, PublicImage } from '@/contracts/catalog-public';
import { pathById, resolvePath, joinPath } from '@/lib/storefront/categories';
import { priceLabel, toCardImage } from '@/lib/storefront/cards';
import {
  isRefined,
  manatToMinor,
  minorToManat,
  pageWindow,
  parseListingParams,
  stateQuery,
  toApiSort,
  withState,
} from '@/lib/storefront/params';

const node = (
  id: string,
  slug: string,
  children: PublicCategoryNode[] = [],
): PublicCategoryNode => ({
  id,
  slug,
  name: slug,
  position: 0,
  image: null,
  contentLocale: 'az',
  children,
});

describe('listing params', () => {
  it('parses, sanitises and defaults', () => {
    const s = parseListingParams({
      sort: 'price-desc',
      brand: ['b', 'B!', 'a', 'a'],
      priceMin: '120',
      priceMax: '20,5',
      inStock: 'true',
      page: '3',
    });
    expect(s).toMatchObject({
      sort: 'price-desc',
      brand: ['a', 'b'],
      priceMin: 2050,
      priceMax: 12000,
      inStock: true,
      page: 3,
    });
    expect(parseListingParams({ sort: 'x', page: '-1', priceMin: 'abc' })).toMatchObject({
      sort: 'recommended',
      page: 1,
      priceMin: null,
    });
  });
  it('converts manat and qepik', () => {
    expect(manatToMinor('20.5')).toBe(2050);
    expect(manatToMinor('1.234')).toBeNull();
    expect(minorToManat(2050)).toBe('20.5');
    expect(minorToManat(2000)).toBe('20');
  });
  it('builds stable URLs and resets the page on filter change', () => {
    const s = parseListingParams({ brand: 'a', page: '2' });
    expect(stateQuery(s)).toBe('?brand=a&page=2');
    expect(withState('/kataloq', s, { sort: 'newest' })).toBe('/kataloq?sort=newest&brand=a');
    expect(withState('/kataloq', s, { page: 3 })).toBe('/kataloq?brand=a&page=3');
    expect(stateQuery(parseListingParams({}))).toBe('');
    expect(isRefined(parseListingParams({}))).toBe(false);
    expect(isRefined(s)).toBe(true);
  });
  it('maps sort and windows pages', () => {
    expect(toApiSort('price-asc')).toBe('price');
    expect(pageWindow(5, 9)).toEqual([1, null, 4, 5, 6, null, 9]);
    expect(pageWindow(1, 2)).toEqual([1, 2]);
  });
});

describe('category helpers', () => {
  const tree = [node('1', 'a', [node('2', 'b')]), node('3', 'c')];
  it('resolves paths', () => {
    expect(resolvePath(tree, ['a', 'b'])?.map((n) => n.id)).toEqual(['1', '2']);
    expect(resolvePath(tree, ['a', 'c'])).toBeNull();
    expect(pathById(tree, '2')?.map((n) => n.slug)).toEqual(['a', 'b']);
    expect(joinPath('/kataloq', ['a', 'b'])).toBe('/kataloq/a/b');
  });
});

describe('cards', () => {
  const fmt = (m: { amountMinor: number }) => `${m.amountMinor / 100}`;
  const money = (n: number) => ({ amountMinor: n, currency: 'AZN' as const });
  it('shows ranges only when the price spans', () => {
    expect(priceLabel(money(1000), money(1000), fmt, 'en')).toBe('10');
    expect(priceLabel(money(1000), money(2000), fmt, 'en')).toBe('10 – 20');
  });
  it('picks a jpeg src and modern sources', () => {
    const img: PublicImage = {
      mediaId: 'm',
      alt: null,
      width: 800,
      height: 1000,
      variants: [
        { width: 320, format: 'jpeg', url: '/media/a.jpg' },
        { width: 640, format: 'jpeg', url: '/media/b.jpg' },
        { width: 1280, format: 'jpeg', url: '/media/c.jpg' },
        { width: 320, format: 'webp', url: '/media/a.webp' },
      ],
    };
    const c = toCardImage(img, 'Name');
    expect(c?.src).toBe('/media/b.jpg');
    expect(c?.alt).toBe('Name');
    expect(c?.sources).toEqual([{ type: 'image/webp', srcSet: '/media/a.webp 320w' }]);
  });
});
