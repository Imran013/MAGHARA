import { describe, expect, it } from 'vitest';
import {
  SLUG_PATTERN,
  codePointLength,
  foldToCode,
  moveItem,
  orderChanged,
  showCounter,
} from './catalog-codes';

describe('foldToCode', () => {
  it('folds Azerbaijani letters and joins words with hyphens', () => {
    expect(foldToCode('Əlcək və Şərf')).toBe('elcek-ve-serf');
    expect(foldToCode('Çiçək ğ ö ü ı')).toBe('cicek-g-o-u-i');
  });
  it('maps dotted capital İ to i', () => {
    expect(foldToCode('İpək')).toBe('ipek');
  });
  it('drops other characters and trims separators', () => {
    expect(foldToCode('  -- A/B (C)! -- ')).toBe('ab-c');
    expect(foldToCode('!!!')).toBe('');
  });
  it('caps at 61 characters without a trailing hyphen', () => {
    const code = foldToCode(`${'a'.repeat(60)} b`);
    expect(code.length).toBeLessThanOrEqual(61);
    expect(code.endsWith('-')).toBe(false);
    expect(code).toMatch(/^[a-z0-9][a-z0-9_-]{0,60}$/);
  });
});

describe('text limits', () => {
  it('counts code points', () => {
    expect(codePointLength('a😀b')).toBe(3);
  });
  it('shows the counter only in the last 20 percent', () => {
    expect(showCounter('a'.repeat(95), 120)).toBe(false);
    expect(showCounter('a'.repeat(96), 120)).toBe(true);
  });
  it('slug pattern', () => {
    expect(SLUG_PATTERN.test('hediyye-qutulari')).toBe(true);
    expect(SLUG_PATTERN.test('Hediyye')).toBe(false);
    expect(SLUG_PATTERN.test('a--b')).toBe(false);
  });
});

describe('ordering', () => {
  it('moves one place and ignores out-of-range moves', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    const same = ['a', 'b'];
    expect(moveItem(same, 0, -1)).toBe(same);
    expect(moveItem(same, 1, 1)).toBe(same);
  });
  it('detects a staged diff', () => {
    expect(orderChanged(['a', 'b'], ['a', 'b'])).toBe(false);
    expect(orderChanged(['a', 'b'], ['b', 'a'])).toBe(true);
  });
});
