import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, LOCALES, isLocale } from './locales';

describe('locales', () => {
  it('exposes az and en with az default', () => {
    expect([...LOCALES]).toEqual(['az', 'en']);
    expect(DEFAULT_LOCALE).toBe('az');
  });
  it('isLocale accepts only known locales', () => {
    expect(isLocale('en')).toBe(true);
    expect(isLocale('ru')).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});
