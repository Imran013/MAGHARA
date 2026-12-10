import { describe, expect, it } from 'vitest';
import {
  groupSecret,
  isTokenRejected,
  recoveryCodesText,
  tokenFromFragment,
} from './staff-auth-flow';

const TOKEN = 'a'.repeat(32);

describe('tokenFromFragment', () => {
  it('reads the token from the t fragment key', () => {
    expect(tokenFromFragment(`#t=${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromFragment(`t=${TOKEN}`)).toBeNull();
  });

  it('returns null when the fragment is missing, empty or under the contract minimum', () => {
    expect(tokenFromFragment('')).toBeNull();
    expect(tokenFromFragment('#')).toBeNull();
    expect(tokenFromFragment('#t=')).toBeNull();
    expect(tokenFromFragment('#t=short')).toBeNull();
  });

  it('rejects values longer than 128 characters', () => {
    expect(tokenFromFragment(`#t=${'b'.repeat(129)}`)).toBeNull();
    expect(tokenFromFragment(`#t=${'b'.repeat(128)}`)).toBe('b'.repeat(128));
  });

  it('ignores a token placed in the query string', () => {
    expect(tokenFromFragment(`?t=${TOKEN}`)).toBeNull();
  });
});

describe('isTokenRejected', () => {
  it('is true only for a field failure on the token', () => {
    expect(isTokenRejected({ kind: 'field', fields: { token: 'invalid_token' } })).toBe(true);
    expect(isTokenRejected({ kind: 'field', fields: { newPassword: 'too_short' } })).toBe(false);
    expect(isTokenRejected({ kind: 'server' })).toBe(false);
  });
});

describe('recoveryCodesText', () => {
  it('writes one code per line with a trailing newline', () => {
    expect(recoveryCodesText(['AAAA', 'BBBB'])).toBe('AAAA\nBBBB\n');
  });
});

describe('groupSecret', () => {
  it('groups a base32 secret in blocks of four', () => {
    expect(groupSecret('ABCDEFGHIJKL')).toBe('ABCD EFGH IJKL');
    expect(groupSecret('ABCDE')).toBe('ABCD E');
    expect(groupSecret('')).toBe('');
  });
});
