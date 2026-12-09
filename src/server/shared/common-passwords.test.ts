import { describe, expect, it } from 'vitest';
import { COMMON_PASSWORD_COUNT, isCommonPassword } from './common-passwords';

describe('common password list (SEC-23)', () => {
  it('bundles at least 100000 entries', () => {
    expect(COMMON_PASSWORD_COUNT).toBeGreaterThanOrEqual(100_000);
  });

  it('matches regardless of case and Unicode compatibility form', () => {
    expect(isCommonPassword('password')).toBe(true);
    expect(isCommonPassword('PassWord')).toBe(true);
    expect(isCommonPassword('ｐａｓｓｗｏｒｄ')).toBe(true); // fullwidth, folds under NFKC
  });

  it('does not match an unlisted random passphrase', () => {
    expect(isCommonPassword('vq7-Lumen-orchard-41-trellis')).toBe(false);
  });
});
