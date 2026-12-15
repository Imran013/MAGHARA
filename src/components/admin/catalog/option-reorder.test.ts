import { describe, expect, it } from 'vitest';
import type { AttributeOptionDto } from '@/contracts/catalog-attributes';
import { MAX_OPTIONS, atOptionLimit, optionName, orderBody, sortedOptions } from './option-reorder';

const opt = (id: string, position: number, label: string | null = id): AttributeOptionDto => ({
  id,
  code: `c-${id}`,
  position,
  translations: { az: label === null ? null : { label }, en: null },
});

describe('option-reorder', () => {
  it('sorts by position and keeps insertion order for ties', () => {
    const input = [opt('b', 2), opt('a', 1), opt('c', 2)];
    expect(sortedOptions(input).map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(input.map((o) => o.id)).toEqual(['b', 'a', 'c']);
  });

  it('flags the 500 limit', () => {
    expect(atOptionLimit(MAX_OPTIONS - 1)).toBe(false);
    expect(atOptionLimit(MAX_OPTIONS)).toBe(true);
  });

  it('falls back to the code when there is no Azerbaijani label', () => {
    expect(optionName(opt('x', 0, null))).toBe('c-x');
  });

  it('builds the order body only for a permutation of the saved ids', () => {
    const saved = [opt('a', 0), opt('b', 1), opt('c', 2)];
    expect(orderBody(saved, ['c', 'a', 'b'])).toEqual({ optionIds: ['c', 'a', 'b'] });
    expect(orderBody(saved, ['a', 'b'])).toBeNull();
    expect(orderBody(saved, ['a', 'a', 'b'])).toBeNull();
    expect(orderBody(saved, ['a', 'b', 'z'])).toBeNull();
    expect(orderBody([], [])).toBeNull();
  });
});
