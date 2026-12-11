import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const base = readFileSync('src/styles/base.css', 'utf8');
const tokens = readFileSync('src/styles/tokens.css', 'utf8');

describe('mg-link underline utility', () => {
  it('guards hover behind hover-capable fine pointers', () => {
    expect(base).toMatch(/@media \(hover: hover\) and \(pointer: fine\) \{\s*\.mg-link:hover::after/);
  });
  it('shows the bar instantly on keyboard focus', () => {
    expect(base).toMatch(/\.mg-link-nav:focus-visible::after \{[^}]*transition: none/);
  });
  it('uses the underline duration token, which collapses under reduced motion', () => {
    expect(base).toContain('var(--mg-duration-underline)');
    const rm = tokens.slice(tokens.indexOf('prefers-reduced-motion'));
    expect(rm).toContain('--mg-duration-underline: 0.01ms');
  });
});
