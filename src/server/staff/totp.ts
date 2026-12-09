import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import { encodeBase32UpperCaseNoPadding } from '@oslojs/encoding';
import { createTOTPKeyURI, generateHOTP } from '@oslojs/otp';
import {
  RECOVERY_CODE_COUNT,
  TOTP_DIGITS,
  TOTP_ISSUER,
  TOTP_PERIOD_S,
  TOTP_SKEW_STEPS,
} from './constants';
import { sha256 } from './tokens';

/** Key material for TOTP secrets at rest (ADR-019 AR-9, G-5). The key never leaves memory. */
export interface TotpKey {
  readonly id: number;
  /** Exactly 32 bytes. */
  readonly key: Uint8Array;
}

const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** AAD = staffUserId || keyId: a stolen ciphertext cannot be replayed onto another account. */
function aad(staffUserId: string, keyId: number): Buffer {
  const id = Buffer.alloc(2);
  id.writeUInt16BE(keyId);
  return Buffer.concat([Buffer.from(staffUserId, 'utf8'), id]);
}

export function newTotpSecret(): Uint8Array {
  return randomBytes(20);
}

/** AES-256-GCM: nonce(12) || ciphertext || tag(16). */
export function encryptTotpSecret(secret: Uint8Array, staffUserId: string, k: TotpKey): Buffer {
  if (k.key.length !== 32) throw new Error('TOTP key must be 32 bytes');
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', k.key, nonce);
  cipher.setAAD(aad(staffUserId, k.id));
  const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]);
}

/** Returns null when the blob was written for another account or key id, or was tampered with. */
export function decryptTotpSecret(
  blob: Uint8Array,
  staffUserId: string,
  keyId: number,
  k: TotpKey,
): Buffer | null {
  if (keyId !== k.id || blob.length < NONCE_BYTES + TAG_BYTES) return null;
  const b = Buffer.from(blob);
  try {
    const decipher = createDecipheriv('aes-256-gcm', k.key, b.subarray(0, NONCE_BYTES));
    decipher.setAAD(aad(staffUserId, keyId));
    decipher.setAuthTag(b.subarray(b.length - TAG_BYTES));
    return Buffer.concat([
      decipher.update(b.subarray(NONCE_BYTES, b.length - TAG_BYTES)),
      decipher.final(),
    ]);
  } catch {
    return null;
  }
}

export const totpStep = (now: Date): number => Math.floor(now.getTime() / 1000 / TOTP_PERIOD_S);

/**
 * Returns the time step a valid code belongs to (current step +-1), or null. Comparison is
 * constant-time per candidate; the caller rejects steps at or below the last accepted one.
 */
export function matchTotp(secret: Uint8Array, code: string, now: Date): number | null {
  const current = totpStep(now);
  const given = Buffer.from(code);
  let match: number | null = null;
  for (let d = -TOTP_SKEW_STEPS; d <= TOTP_SKEW_STEPS; d++) {
    const step = current + d;
    const expected = Buffer.from(generateHOTP(secret, BigInt(step), TOTP_DIGITS));
    if (expected.length === given.length && timingSafeEqual(expected, given)) {
      match = match === null ? step : Math.max(match, step);
    }
  }
  return match;
}

/** Test and tooling helper: the code an authenticator would show at `now`. */
export function totpCodeAt(secret: Uint8Array, now: Date): string {
  return generateHOTP(secret, BigInt(totpStep(now)), TOTP_DIGITS);
}

export function otpauthUri(secret: Uint8Array, accountEmail: string): string {
  return createTOTPKeyURI(TOTP_ISSUER, accountEmail, secret, TOTP_PERIOD_S, TOTP_DIGITS);
}

export const secretToBase32 = (secret: Uint8Array): string =>
  encodeBase32UpperCaseNoPadding(secret);

/** 10 codes of 120 bits (24 base32 characters, shown as 6 groups of 4) (SEC-40, G-6). */
export function generateRecoveryCodes(): { display: string[]; hashes: Buffer[] } {
  const display: string[] = [];
  const hashes: Buffer[] = [];
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    const code = encodeBase32UpperCaseNoPadding(randomBytes(15));
    display.push(code.match(/.{4}/g)?.join('-') ?? code);
    hashes.push(hashRecoveryCode(code));
  }
  return { display, hashes };
}

/** `code` is the normalised 24-character form (see `recoveryCodeSchema`). */
export const hashRecoveryCode = (code: string): Buffer => sha256(code);
