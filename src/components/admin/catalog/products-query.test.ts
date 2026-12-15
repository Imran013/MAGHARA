import { describe, expect, it } from 'vitest';
import { buildSearch } from '../admin-query';
import {
  EMPTY_FILTERS,
  activeFilterCount,
  filterUpdates,
  hasActiveFilters,
  mergePage,
  parseProductFilters,
  productsListPath,
} from './products-query';

const ID_A = '0197a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const ID_B = '0197a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
const parse = (query: string) => parseProductFilters(new URLSearchParams(query));

describe('parseProductFilters', () => {
  it('returns empty filters for an empty URL', () => {
    expect(parse('')).toEqual(EMPTY_FILTERS);
  });

  it('reads every supported key', () => {
    const f = parse(
      `q=%20kub%20&status=draft&kind=gift_box&categoryId=${ID_A}&brandId=${ID_B}&missingEn=true&sort=name`,
    );
    expect(f).toEqual({
      q: 'kub',
      status: 'draft',
      kind: 'gift_box',
      categoryId: ID_A,
      brandId: ID_B,
      missingEn: true,
      sort: 'name',
    });
  });

  it('drops values the API would reject', () => {
    const f = parse('status=live&kind=x&categoryId=nope&brandId=1&missingEn=yes&sort=price');
    expect(f).toEqual(EMPTY_FILTERS);
  });
});

describe('productsListPath', () => {
  it('has no query string without filters', () => {
    expect(productsListPath(EMPTY_FILTERS)).toBe('/api/v1/admin/products');
  });

  it('maps filters to API parameters and omits the default sort', () => {
    const path = productsListPath({
      ...EMPTY_FILTERS,
      q: 'qutu',
      status: 'published',
      categoryId: ID_A,
      missingEn: true,
    });
    const url = new URL(path, 'http://x');
    expect(url.pathname).toBe('/api/v1/admin/products');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: 'qutu',
      status: 'published',
      categoryId: ID_A,
      missingEn: 'true',
    });
  });

  it('sends a non-default sort and the cursor', () => {
    const url = new URL(productsListPath({ ...EMPTY_FILTERS, sort: 'name' }, 'abc=='), 'http://x');
    expect(url.searchParams.get('sort')).toBe('name');
    expect(url.searchParams.get('cursor')).toBe('abc==');
  });
});

describe('filterUpdates', () => {
  it('removes keys for empty and default values', () => {
    expect(filterUpdates({ q: '', status: null, missingEn: false, sort: '-updatedAt' })).toEqual({
      q: null,
      status: null,
      missingEn: null,
      sort: null,
    });
  });

  it('only touches the keys in the patch and round-trips through the URL', () => {
    const current = new URLSearchParams('status=draft&q=a');
    const next = buildSearch(current, filterUpdates({ brandId: ID_B, sort: 'name' }));
    expect(parse(next.slice(1))).toEqual({
      ...EMPTY_FILTERS,
      q: 'a',
      status: 'draft',
      brandId: ID_B,
      sort: 'name',
    });
  });
});

describe('activeFilterCount and hasActiveFilters', () => {
  it('does not count search text or sort as a filter', () => {
    expect(activeFilterCount({ ...EMPTY_FILTERS, q: 'x', sort: 'name' })).toBe(0);
    expect(activeFilterCount({ ...EMPTY_FILTERS, status: 'draft', missingEn: true })).toBe(2);
  });

  it('treats search text as narrowing for the empty state', () => {
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, q: 'x' })).toBe(true);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, kind: 'standard' })).toBe(true);
  });
});

describe('mergePage', () => {
  const row = (id: string) => ({ id });

  it('appends the next page and takes its cursor', () => {
    const merged = mergePage(
      { items: [row('1'), row('2')], nextCursor: 'c1' },
      { items: [row('3'), row('4')], nextCursor: 'c2' },
    );
    expect(merged.items.map((r) => r.id)).toEqual(['1', '2', '3', '4']);
    expect(merged.nextCursor).toBe('c2');
    expect(merged.added).toBe(2);
  });

  it('does not repeat rows already shown and counts only new ones', () => {
    const merged = mergePage(
      { items: [row('1'), row('2')], nextCursor: 'c1' },
      { items: [row('2'), row('3')], nextCursor: null },
    );
    expect(merged.items.map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(merged.nextCursor).toBeNull();
    expect(merged.added).toBe(1);
  });
});
