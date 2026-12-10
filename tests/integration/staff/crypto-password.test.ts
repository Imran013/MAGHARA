import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { AppError, verifyPassword as verifyPasswordIn } from '@/server/shared';
import {
  ARGON2_PARAMS,
  checkNewPassword,
  dummyHash,
  hashPassword,
  needsRehash,
  verifyPassword,
} from '@/server/staff/password';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  matchTotp,
  newTotpSecret,
  totpCodeAt,
} from '@/server/staff/totp';
import { generateToken, ipPrefix, normalizeEmail } from '@/server/staff/tokens';
import { readCookie, staffCookie } from '@/server/staff/cookie';
import { recoveryCodeSchema, staffInviteAcceptBody, totpCodeSchema } from '@/contracts/staff-auth';

const KEY = { id: 1, key: Uint8Array.from({ length: 32 }, (_, i) => i) };
const USER = '0190a000-0000-7000-8000-000000000001';

describe('TOTP secret encryption (AES-256-GCM, AAD = userId || keyId)', () => {
  it('round-trips and never contains the plain secret', () => {
    const secret = newTotpSecret();
    const blob = encryptTotpSecret(secret, USER, KEY);
    expect(blob.length).toBe(12 + 20 + 16);
    expect(Buffer.from(blob).includes(Buffer.from(secret))).toBe(false);
    expect(Buffer.from(decryptTotpSecret(blob, USER, 1, KEY)!)).toEqual(Buffer.from(secret));
  });
  it('uses a fresh nonce each time', () => {
    const s = newTotpSecret();
    expect(encryptTotpSecret(s, USER, KEY).equals(encryptTotpSecret(s, USER, KEY))).toBe(false);
  });
  it('fails for another account, another key id, a wrong key or a tampered blob', () => {
    const blob = encryptTotpSecret(newTotpSecret(), USER, KEY);
    expect(decryptTotpSecret(blob, '0190a000-0000-7000-8000-000000000002', 1, KEY)).toBeNull();
    expect(decryptTotpSecret(blob, USER, 2, KEY)).toBeNull();
    expect(decryptTotpSecret(blob, USER, 1, { id: 1, key: new Uint8Array(32) })).toBeNull();
    const bad = Buffer.from(blob);
    bad[20] = bad[20]! ^ 1;
    expect(decryptTotpSecret(bad, USER, 1, KEY)).toBeNull();
    expect(decryptTotpSecret(new Uint8Array(5), USER, 1, KEY)).toBeNull();
  });
});

describe('TOTP matching (RFC 6238, SHA-1, 6 digits, 30 s, +-1 step)', () => {
  const secret = Uint8Array.from(Buffer.from('12345678901234567890')); // RFC 6238 test secret
  it('matches the RFC 6238 test vector (T = 59 s -> 94287082 -> last 6 digits 287082)', () => {
    expect(totpCodeAt(secret, new Date(59_000))).toBe('287082');
  });
  it('accepts the previous, current and next step and nothing else', () => {
    const now = new Date(1_700_000_000_000);
    for (const d of [-1, 0, 1]) {
      const code = totpCodeAt(secret, new Date(now.getTime() + d * 30_000));
      expect(matchTotp(secret, code, now)).toBe(Math.floor(now.getTime() / 30_000) + d);
    }
    for (const d of [-3, -2, 2, 3]) {
      const code = totpCodeAt(secret, new Date(now.getTime() + d * 30_000));
      // a 6-digit collision with a neighbouring step is possible but astronomically unlikely here
      expect(matchTotp(secret, code, now)).toBeNull();
    }
  });
  it('rejects malformed codes without throwing', () => {
    for (const bad of ['', '12345', '1234567', 'abcdef']) {
      expect(matchTotp(secret, bad, new Date(1_700_000_000_000))).toBeNull();
    }
  });
});

describe('recovery codes', () => {
  it('are 10 distinct codes of 24 base32 characters, hashed with SHA-256', () => {
    const { display, hashes } = generateRecoveryCodes();
    expect(display).toHaveLength(10);
    expect(new Set(display).size).toBe(10);
    expect(hashes.every((h) => h.length === 32)).toBe(true);
    for (const [i, d] of display.entries()) {
      const plain = d.replaceAll('-', '');
      expect(plain).toMatch(/^[A-Z2-7]{24}$/);
      expect(hashRecoveryCode(plain).equals(hashes[i]!)).toBe(true);
    }
  });
  it('input schema tolerates case, spaces and dashes (property)', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Z2-7]{24}$/), (code) => {
        const shown = (code.match(/.{4}/g) ?? []).join(fc.sample(fc.constantFrom('-', ' '), 1)[0]!);
        expect(recoveryCodeSchema.parse(shown.toLowerCase())).toBe(code);
      }),
      { numRuns: 100 },
    );
    expect(recoveryCodeSchema.safeParse('A'.repeat(23)).success).toBe(false);
    expect(recoveryCodeSchema.safeParse('1'.repeat(24)).success).toBe(false);
    expect(totpCodeSchema.parse('123 456')).toBe('123456');
    expect(totpCodeSchema.safeParse('12345a').success).toBe(false);
  });
});

describe('passwords', () => {
  it('hashes with argon2id at the configured cost and verifies', async () => {
    const phc = await hashPassword('correct horse battery staple');
    expect(phc).toContain(
      `$argon2id$v=19$m=${ARGON2_PARAMS.memoryCost},t=${ARGON2_PARAMS.timeCost},p=${ARGON2_PARAMS.parallelism}$`,
    );
    expect(needsRehash(phc)).toBe(false);
    expect(await verifyPassword(phc, 'correct horse battery staple')).toBe(true);
    expect(await verifyPassword(phc, 'correct horse battery stapl3')).toBe(false);
  });
  it('treats NFC and NFD forms of the same password as equal (NFKC before hashing)', async () => {
    const phc = await hashPassword('Şifrə-güclü-123456');
    expect(await verifyPassword(phc, 'Şifrə-güclü-123456'.normalize('NFD'))).toBe(true);
  });
  it('a malformed stored hash is a mismatch, not an error', async () => {
    expect(await verifyPassword('not-a-phc-string', 'x')).toBe(false);
    expect(needsRehash('not-a-phc-string')).toBe(true);
  });
  it('the dummy hash is a real argon2id hash with the current parameters', async () => {
    const d = await dummyHash();
    expect(d).toContain('$argon2id$');
    expect(needsRehash(d)).toBe(false);
  });
  it('caps concurrent hashing: the excess gets 503 service-unavailable', async () => {
    const phc = await dummyHash();
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () => verifyPassword(phc, 'x')),
    );
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(rejected.length).toBeGreaterThanOrEqual(1);
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(AppError);
      expect(((r as PromiseRejectedResult).reason as AppError).slug).toBe('service-unavailable');
    }
    // The slots are released afterwards.
    expect(await verifyPassword(phc, 'x')).toBe(false);
  });
  it('hash slots are per realm: saturated customer hashing does not 503 staff', async () => {
    const phc = await dummyHash();
    const flood = Promise.allSettled(
      Array.from({ length: 8 }, () => verifyPasswordIn(phc, 'x', 'customer')),
    );
    expect(await verifyPassword(phc, 'x')).toBe(false); // staff slot pool is untouched
    expect((await flood).some((r) => r.status === 'rejected')).toBe(true);
  });
  it('policy: 12-128 code points after NFKC, context words refused, no composition rules', () => {
    const ctx = { email: 'jane.doe@example.invalid', fullName: 'Jane Doe' };
    expect(checkNewPassword('short one', ctx)).toBe('too_short');
    expect(checkNewPassword('x'.repeat(129), ctx)).toBe('too_long');
    expect(checkNewPassword('x'.repeat(128), ctx)).toBeNull();
    expect(checkNewPassword('alllowercaseandlong', ctx)).toBeNull();
    expect(checkNewPassword('MaghaRa-2026-secret', ctx)).toBe('context_word');
    expect(checkNewPassword('mağara parolu 123456', ctx)).toBe('context_word');
    expect(checkNewPassword('my jane.doe password', ctx)).toBe('context_word');
    // 12 emoji are 12 code points, 24 UTF-16 units: the rule counts code points.
    expect(checkNewPassword('😀'.repeat(12), ctx)).toBeNull();
    expect(checkNewPassword('😀'.repeat(11), ctx)).toBe('too_short');
    // SEC-23: offline common-password list, any case / NFKC form.
    expect(checkNewPassword('1q2w3e4r5t6y', ctx)).toBe('too_common');
    expect(checkNewPassword('1Q2W3E4R5T6Y', ctx)).toBe('too_common');
    expect(checkNewPassword('１ｑ２ｗ３ｅ４ｒ５ｔ６ｙ', ctx)).toBe('too_common');
  });
  it('invite-accept schema bounds the password by code points', () => {
    const ok = (p: string) =>
      staffInviteAcceptBody.safeParse({ token: 'T'.repeat(52), newPassword: p }).success;
    expect(ok('a'.repeat(12))).toBe(true);
    expect(ok('a'.repeat(11))).toBe(false);
    expect(ok('😀'.repeat(12))).toBe(true);
    expect(ok('a'.repeat(129))).toBe(false);
  });
});

describe('tokens and cookies', () => {
  it('session tokens are 32 random bytes in base32 and never repeat', () => {
    const seen = new Set(Array.from({ length: 200 }, generateToken));
    expect(seen.size).toBe(200);
    for (const t of seen) expect(t).toMatch(/^[A-Z2-7]{52}$/);
  });
  it('normalizeEmail is idempotent', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(normalizeEmail(normalizeEmail(s))).toBe(normalizeEmail(s));
      }),
      { numRuns: 200 },
    );
  });
  it('readCookie finds the exact cookie name only', () => {
    expect(readCookie('a=1; __Host-mg_staff=abc; b=2', '__Host-mg_staff')).toBe('abc');
    expect(readCookie('x__Host-mg_staff=abc', '__Host-mg_staff')).toBeUndefined();
    expect(readCookie('__Host-mg_staff=', '__Host-mg_staff')).toBeUndefined();
    expect(readCookie(null, '__Host-mg_staff')).toBeUndefined();
  });
  it('the cookie carries exactly the __Host- attributes and never a Domain', () => {
    const c = staffCookie('TOKEN', 43200.9);
    expect(c).toBe(
      '__Host-mg_staff=TOKEN; Max-Age=43200; Path=/; Secure; HttpOnly; SameSite=Strict',
    );
  });
  it('session IP prefixes stay coarse', () => {
    expect(ipPrefix('203.0.113.77')).toBe('203.0.113.0/24');
    expect(ipPrefix('2001:db8:abcd:12::1')).toBe('2001:db8:abcd::/48');
    expect(ipPrefix(undefined)).toBeNull();
  });
});
