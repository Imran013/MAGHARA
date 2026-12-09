import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import az from '@/messages/az.json';
import en from '@/messages/en.json';
import { compareCatalogues, flatten } from '@/i18n/check-keys';
import { routing } from '@/i18n/routing';
import { DEFAULT_LOCALE, LOCALES } from '@/contracts/locales';

describe('message catalogues', () => {
  it('az and en have the same keys and placeholders', () => {
    expect(compareCatalogues(az, en)).toEqual([]);
    expect(Object.keys(flatten(az)).length).toBeGreaterThan(20);
  });

  it('the checker reports missing keys, empty values and placeholder drift', () => {
    const base = { a: 'x {n}', b: { c: 'y' } };
    expect(compareCatalogues(base, { a: 'x', b: {} })).toEqual(
      expect.arrayContaining(['missing in other: b.c', 'placeholder mismatch: a']),
    );
    expect(compareCatalogues(base, { a: 'x {n}', b: { c: ' ' }, d: 'z' })).toEqual(
      expect.arrayContaining(['empty value: b.c', 'missing in base: d']),
    );
  });
});

describe('routing', () => {
  it('matches the LOCALES constant and the ADR-022 settings', () => {
    expect(routing.locales).toEqual(LOCALES);
    expect(routing.defaultLocale).toBe(DEFAULT_LOCALE);
    expect(routing.localePrefix).toBe('as-needed');
    expect(routing.localeDetection).toBe(false);
    expect(routing.alternateLinks).toBe(false);
    expect(routing.localeCookie).toBe(false);
  });

  it('localises the information-architecture segments', () => {
    expect(routing.pathnames['/kataloq']).toEqual({ az: '/kataloq', en: '/catalog' });
    expect(routing.pathnames['/hediyye-qutulari']).toEqual({
      az: '/hediyye-qutulari',
      en: '/gift-boxes',
    });
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('no hardcoded UI strings', () => {
  const files = [...walk('src/app'), ...walk('src/components')].filter((f) => f.endsWith('.tsx'));
  it('finds the UI files', () => expect(files.length).toBeGreaterThan(8));
  // Text children are enforced by eslint (react/jsx-no-literals); this covers accessible-name attributes.
  it.each(files)('%s has no literal aria-label/alt/title/placeholder', (f) => {
    expect(readFileSync(f, 'utf8')).not.toMatch(/\b(aria-label|alt|title|placeholder)="[^"]/);
  });
});

describe('root layouts take lang from the LOCALES constant', () => {
  it('never writes the raw path into <html lang>', () => {
    const doc = readFileSync('src/components/layout/RootDocument.tsx', 'utf8');
    expect(doc).toMatch(/lang: 'az' \| 'en'/);
    const layout = readFileSync('src/app/[locale]/layout.tsx', 'utf8');
    expect(layout).toMatch(/hasLocale\(LOCALES, locale\)/);
  });
});
