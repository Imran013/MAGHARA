import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { normalizeAz, normalizeEn, normalizeSearchText, sanitizeText, slugifyAz } from './text';

describe('normalizeAz', () => {
  it('applies Azerbaijani case rules (İ -> i, I -> ı -> i)', () => {
    expect(normalizeAz('İSMAYIL')).toBe('ismayil');
    expect(normalizeAz('ISIQ')).toBe('isiq');
    expect(normalizeAz('ılıq')).toBe('iliq');
  });

  it('folds ə ş ç ğ ı ö ü and strips other diacritics', () => {
    expect(normalizeAz('Əhməd Şəfəq Çörək Ğ Öz Üzüm')).toBe('ehmed sefeq corek g oz uzum');
    expect(normalizeAz('café résumé')).toBe('cafe resume');
  });

  it('is NFC-stable for decomposed İ and collapses punctuation', () => {
    expect(normalizeAz('İstanbul')).toBe('istanbul');
    expect(normalizeAz('  Hədiyyə --- qutusu!! ')).toBe('hediyye qutusu');
  });

  it('is idempotent (property)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (s) => {
        const once = normalizeAz(s);
        expect(normalizeAz(once)).toBe(once);
      }),
      { numRuns: 500 },
    );
    const az = fc.string({ unit: fc.constantFrom(...'İIıiƏəŞşÇçĞğÖöÜü -_aAbB09'.split('')) });
    fc.assert(
      fc.property(az, (s) => normalizeAz(normalizeAz(s)) === normalizeAz(s)),
      { numRuns: 500 },
    );
  });

  it('never leaves folded characters behind (property)', () => {
    const az = fc.string({ unit: fc.constantFrom(...'İIıiƏəŞşÇçĞğÖöÜü -_xyz'.split('')) });
    fc.assert(
      fc.property(az, (s) => !/[əşçğıöü]/.test(normalizeAz(s))),
      { numRuns: 300 },
    );
  });
});

describe('slugifyAz', () => {
  it('builds ASCII slugs from Azerbaijani text', () => {
    expect(slugifyAz('Kişi üçün Hədiyyə Qutusu')).toBe('kisi-ucun-hediyye-qutusu');
    expect(slugifyAz('  --Çanta & Pul kisəsi--  ')).toBe('canta-pul-kisesi');
    expect(slugifyAz('')).toBe('');
  });

  it('is idempotent, ASCII-only, <= 80 chars, no edge or double hyphens (property)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 300 }), (s) => {
        const slug = slugifyAz(s);
        expect(slug).toMatch(/^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/);
        expect(slug.length).toBeLessThanOrEqual(80);
        expect(slugifyAz(slug)).toBe(slug);
      }),
      { numRuns: 500 },
    );
  });
});

describe('slugifyAz empty result and fallback', () => {
  it('returns an empty string when there is nothing to slugify (callers must handle it)', () => {
    expect(slugifyAz('???')).toBe('');
    expect(slugifyAz('日本語')).toBe('');
  });

  it('uses the slugified fallback only when the result would be empty', () => {
    expect(slugifyAz('???', { fallback: 'Yeni Məhsul' })).toBe('yeni-mehsul');
    expect(slugifyAz('Kişi', { fallback: 'x' })).toBe('kisi');
    expect(slugifyAz('???', { fallback: '!!!' })).toBe('');
  });
});

describe('sanitizeText invisible marks (SEC-16)', () => {
  it('strips LRM, RLM and ALM in single-line and multiline text', () => {
    expect(sanitizeText('a\u200eb\u200fc\u061cd')).toBe('abcd');
    expect(sanitizeText('a\u200eb\n\u200fc\u061cd', { multiline: true })).toBe('ab\ncd');
  });

  it('strips zero-width characters U+200B-U+200D and U+FEFF from single-line text', () => {
    expect(sanitizeText('a\u200bb\u200cc\u200dd\ufeffe')).toBe('abcde');
  });

  it('keeps zero-width joiners in multiline text (emoji sequences)', () => {
    expect(sanitizeText('a\u200db', { multiline: true })).toBe('a\u200db');
  });
});

describe('sanitizeText (SEC-16)', () => {
  it('normalises to NFC', () => {
    expect(sanitizeText('e\u0301')).toBe('\u00e9');
  });

  it('strips C0/C1 controls (including tab and newline) in single-line fields', () => {
    expect(sanitizeText('a\u0000b\tc\nd\u007fe\u0085f\u009fg')).toBe('abcdefg');
  });

  it('strips bidi overrides and isolates', () => {
    expect(sanitizeText('a\u202eb\u202ac\u202dd\u2066e\u2069f')).toBe('abcdef');
  });

  it('keeps \\n in multiline fields, converts CR/CRLF to LF, still strips the rest', () => {
    expect(sanitizeText('a\r\nb\rc\nd\u0000e\tf\u202e', { multiline: true })).toBe(
      'a\nb\nc\nde' + 'f',
    );
  });

  it('keeps ordinary Azerbaijani text and emoji intact', () => {
    expect(sanitizeText('Əhməd 🎁 çörək')).toBe('Əhməd 🎁 çörək');
  });

  it('is idempotent (property)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), fc.boolean(), (s, multiline) => {
        const once = sanitizeText(s, { multiline });
        expect(sanitizeText(once, { multiline })).toBe(once);
        expect(once).not.toMatch(/[\u202a-\u202e\u2066-\u2069\u0000]/);
      }),
      { numRuns: 300 },
    );
  });
});

describe('normalizeEn / normalizeSearchText', () => {
  it('folds case, diacritics and az letters', () => {
    expect(normalizeEn('Café RÉSUMÉ')).toBe('cafe resume');
    expect(normalizeEn('Əhməd Şəfəq ılıq İSMAYIL')).toBe('ehmed sefeq iliq ismayil');
    expect(normalizeEn('ＦＵＬＬ-width!!')).toBe('full width');
  });

  it('dispatches by locale', () => {
    expect(normalizeSearchText('Hədiyyə Qutusu', 'az')).toBe(normalizeAz('Hədiyyə Qutusu'));
    expect(normalizeSearchText('Gift  Box!', 'en')).toBe('gift box');
    expect(normalizeSearchText('Hədiyyə', 'en')).toBe('hediyye');
  });

  it('is idempotent and keeps locales isolated (property)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (s) => {
        const en = normalizeEn(s);
        expect(normalizeEn(en)).toBe(en);
        expect(normalizeSearchText(s, 'en')).toBe(en);
        expect(normalizeSearchText(s, 'az')).toBe(normalizeAz(s));
      }),
      { numRuns: 200 },
    );
  });

  it('output is clean over a diacritic-heavy alphabet (property)', () => {
    const alphabet = [...'əƏıİşŞçÇğĞöÖüÜéÈñÅøßa bZ9-_!\u0307\u0301'];
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...alphabet), { maxLength: 40 }), (chars) => {
        const out = normalizeEn(chars.join(''));
        expect(out).toMatch(/^([\p{L}\p{N}]+( [\p{L}\p{N}]+)*)?$/u);
        expect(out).not.toMatch(/\p{M}/u);
        expect(out).not.toMatch(/[əı]/);
      }),
      { numRuns: 500 },
    );
  });
});
