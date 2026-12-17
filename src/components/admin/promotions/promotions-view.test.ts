import { describe, expect, it } from 'vitest';
import {
  bakuToIso,
  displayCode,
  filterUpdates,
  isoToBaku,
  kindOf,
  minorToDecimal,
  parseDecimalToMinor,
  parseLimit,
  parsePromotionFilters,
  promotionsListPath,
  splitKind,
  usageText,
} from './promotions-view';

const params = (s: string) => new URLSearchParams(s);

describe('promotion filters', () => {
  it('drops malformed URL values', () => {
    expect(parsePromotionFilters(params('status=nope&q=a&offset=-3'))).toEqual({
      q: 'a',
      status: null,
      offset: 0,
    });
  });
  it('round-trips into the API path and URL updates', () => {
    const f = parsePromotionFilters(params('status=draft&q=yay&offset=24'));
    expect(promotionsListPath(f)).toBe(
      '/api/v1/admin/promotions?limit=24&q=yay&status=draft&offset=24',
    );
    expect(filterUpdates({ ...f, offset: 0 }).offset).toBeNull();
  });
});

describe('kind', () => {
  it('maps scope and type both ways', () => {
    expect(kindOf('product', 'percent')).toBe('product_percent');
    expect(kindOf('order', 'fixed')).toBe('order_fixed');
    expect(kindOf('product', 'free_delivery')).toBe('free_delivery');
    expect(splitKind('order_fixed')).toEqual({ scope: 'order', type: 'fixed' });
    expect(splitKind('free_delivery').type).toBe('free_delivery');
  });
});

describe('numbers', () => {
  it('parses decimals to minor units', () => {
    expect(parseDecimalToMinor('12,5')).toBe(1250);
    expect(parseDecimalToMinor('0.05')).toBe(5);
    expect(parseDecimalToMinor('10')).toBe(1000);
    expect(parseDecimalToMinor('1.234')).toBeNull();
    expect(parseDecimalToMinor('-1')).toBeNull();
    expect(parseDecimalToMinor('')).toBeNull();
  });
  it('formats minor units back', () => {
    expect(minorToDecimal(1250)).toBe('12.5');
    expect(minorToDecimal(1000)).toBe('10');
    expect(minorToDecimal(5)).toBe('0.05');
  });
  it('parses limits', () => {
    expect(parseLimit('')).toBeNull();
    expect(parseLimit('5')).toBe(5);
    expect(parseLimit('0')).toBe('invalid');
    expect(parseLimit('x')).toBe('invalid');
  });
  it('shows usage with and without a limit', () => {
    expect(usageText(2, 1, 10)).toBe('3 / 10');
    expect(usageText(0, 0, null)).toBe('0');
  });
});

describe('Baku time', () => {
  it('converts between wall clock and instants', () => {
    expect(bakuToIso('2026-12-17T09:30')).toBe('2026-12-17T05:30:00.000Z');
    expect(isoToBaku('2026-12-17T05:30:00.000Z')).toBe('2026-12-17T09:30');
    expect(bakuToIso('garbage')).toBeNull();
  });
});

describe('codes', () => {
  it('upper-cases', () => expect(displayCode(' yay25 ')).toBe('YAY25'));
});
