import { describe, expect, it } from 'vitest';
import { MONEY_MAX_MINOR, formatMinor, formatPriceRange, minorToInput, parseManat } from './money';

describe('parseManat', () => {
  it('converts manat text to whole qepik', () => {
    expect(parseManat('12')).toEqual({ ok: true, minor: 1200 });
    expect(parseManat('12,5')).toEqual({ ok: true, minor: 1250 });
    expect(parseManat('12.50')).toEqual({ ok: true, minor: 1250 });
    expect(parseManat(' 0,07 ')).toEqual({ ok: true, minor: 7 });
    expect(parseManat('0')).toEqual({ ok: true, minor: 0 });
    expect(parseManat('7,')).toEqual({ ok: true, minor: 700 });
  });

  it('is exact where floats drift', () => {
    expect(parseManat('0,29')).toEqual({ ok: true, minor: 29 });
    expect(parseManat('1.15')).toEqual({ ok: true, minor: 115 });
  });

  it('rejects more than two decimals', () => {
    expect(parseManat('1,234')).toEqual({ ok: false, reason: 'decimals' });
    expect(parseManat('1.000')).toEqual({ ok: false, reason: 'decimals' });
  });

  it('rejects empty, negative, grouped and exponent input', () => {
    expect(parseManat('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseManat('  ')).toEqual({ ok: false, reason: 'empty' });
    for (const bad of ['-1', '1 000', '1e3', 'abc', ',5', '1,2,3', '+3']) {
      expect(parseManat(bad)).toEqual({ ok: false, reason: 'format' });
    }
  });

  it('accepts exactly 10^12 qepik and rejects one more', () => {
    expect(parseManat('10000000000')).toEqual({ ok: true, minor: MONEY_MAX_MINOR });
    expect(parseManat('10000000000,01')).toEqual({ ok: false, reason: 'range' });
    expect(parseManat('10000000001')).toEqual({ ok: false, reason: 'range' });
    expect(parseManat('99999999999999999999')).toEqual({ ok: false, reason: 'range' });
  });
});

describe('minorToInput and formatMinor', () => {
  it('round-trips qepik through the input text', () => {
    for (const minor of [0, 1, 7, 99, 100, 1250, 123_456, MONEY_MAX_MINOR]) {
      expect(parseManat(minorToInput(minor))).toEqual({ ok: true, minor });
    }
  });

  it('pads the fraction and uses a decimal comma', () => {
    expect(minorToInput(5)).toBe('0,05');
    expect(minorToInput(1250)).toBe('12,50');
  });

  it('formats with currency and grouped thousands', () => {
    expect(formatMinor(1250)).toBe('12,50 AZN');
    expect(formatMinor(123_456_789)).toBe('1 234 567,89 AZN');
  });
});

describe('formatPriceRange', () => {
  it('shows one value when equal, a range otherwise, and a dash when unknown', () => {
    expect(formatPriceRange(1250, 1250)).toBe('12,50 AZN');
    expect(formatPriceRange(1000, 2500)).toBe('10,00 AZN - 25,00 AZN');
    expect(formatPriceRange(1000, null)).toBe('10,00 AZN');
    expect(formatPriceRange(null, null)).toBe('-');
  });
});
