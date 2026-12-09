import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { jsonLdScript, serializeJsonLd } from './json-ld';

describe('jsonLdScript (VC-M0-15)', () => {
  it('cannot close the script element and parses back to the same object', () => {
    const data = { name: '</script><script>alert(1)</script>', note: '<!-- x --> & y' };
    const out = serializeJsonLd(data);
    expect(out).not.toContain('</script');
    expect(out).not.toContain('<');
    expect(out).not.toContain('>');
    expect(out).not.toContain('&');
    expect(JSON.parse(out)).toEqual(data);
  });

  it('escapes U+2028 and U+2029 as \\uXXXX', () => {
    const out = serializeJsonLd({ a: 'x\u2028y\u2029z' });
    expect(out).not.toMatch(/[\u2028\u2029]/);
    expect(out).toContain('\\u2028');
    expect(out).toContain('\\u2029');
    expect(JSON.parse(out)).toEqual({ a: 'x\u2028y\u2029z' });
  });

  it('round-trips arbitrary JSON values (property)', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        const out = serializeJsonLd(v);
        expect(out).not.toMatch(/[<>&\u2028\u2029]/);
        expect(JSON.parse(out)).toEqual(JSON.parse(JSON.stringify(v)));
      }),
      { numRuns: 300 },
    );
  });

  it('round-trips strings built from the dangerous characters (property)', () => {
    const dangerous = fc.string({
      unit: fc.constantFrom('<', '>', '&', '\u2028', '\u2029', '/', 's', '"', '\\'),
    });
    fc.assert(
      fc.property(dangerous, (s) => {
        const out = serializeJsonLd({ s });
        expect(out).not.toMatch(/[<>&\u2028\u2029]/);
        expect((JSON.parse(out) as { s: string }).s).toBe(s);
      }),
      { numRuns: 300 },
    );
  });

  it('returns script props with the escaped payload', () => {
    const props = jsonLdScript({ name: '</script>' });
    expect(props.type).toBe('application/ld+json');
    expect(props.dangerouslySetInnerHTML.__html).toBe('{"name":"\\u003c/script\\u003e"}');
  });

  it('rejects values that are not JSON-serialisable', () => {
    expect(() => serializeJsonLd(undefined)).toThrow(TypeError);
  });
});
