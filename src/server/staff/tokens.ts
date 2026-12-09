import 'server-only';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';
import { encodeBase32UpperCaseNoPadding } from '@oslojs/encoding';

/** 32 CSPRNG bytes, base32 (ADR-005). The raw value lives only in the cookie or the link. */
export function generateToken(): string {
  return encodeBase32UpperCaseNoPadding(randomBytes(32));
}

/**
 * Operator-issued reset links (`staff:recover --issue-reset-link`) carry this prefix inside the
 * secret. `auth_tokens.purpose` is a closed DB set, so the prefix is what binds the token to the
 * operator path: `generateToken()` output is base32 (no '-'), so a self-service mailed token can
 * never start with it, and the hash covers the whole string, so it cannot be added afterwards.
 */
export const OPERATOR_RESET_PREFIX = 'OP-';

export const generateOperatorResetToken = (): string =>
  `${OPERATOR_RESET_PREFIX}${generateToken()}`;
export const isOperatorResetToken = (token: string): boolean =>
  token.startsWith(OPERATOR_RESET_PREFIX);

export function sha256(value: string | Uint8Array): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Email as the lock/rate-limit identity: NFKC, trimmed, lower-cased (emails are ASCII-validated). */
export function normalizeEmail(email: string): string {
  return email.normalize('NFKC').trim().toLowerCase();
}

/** `sha256(normalised email)` hex: the lock key material, same for existing and unknown emails. */
export function emailLockId(email: string): string {
  return sha256(normalizeEmail(email)).toString('hex');
}

/** HMAC pseudonym for audit rows (no plain email in `audit_log`). */
export function emailPseudonym(email: string, key: Uint8Array | undefined): string | undefined {
  if (!key) return undefined;
  return `h:${createHmac('sha256', key).update(normalizeEmail(email)).digest('hex').slice(0, 16)}`;
}

/** Expands any valid IPv6 text form (compressed `::`, embedded IPv4) into 8 hextets, or null. */
function expandIpv6(ip: string): string[] | null {
  if (!isIPv6(ip)) return null;
  let text = ip.split('%')[0] ?? ip;
  const tail = text.slice(text.lastIndexOf(':') + 1);
  if (tail.includes('.')) {
    const o = tail.split('.').map(Number);
    const hi = (((o[0] ?? 0) << 8) | (o[1] ?? 0)).toString(16);
    const lo = (((o[2] ?? 0) << 8) | (o[3] ?? 0)).toString(16);
    text = `${text.slice(0, text.lastIndexOf(':') + 1)}${hi}:${lo}`;
  }
  const [head = '', rest] = text.split('::');
  const a = head === '' ? [] : head.split(':');
  const b = rest === undefined || rest === '' ? [] : rest.split(':');
  const fill = rest === undefined ? [] : Array<string>(8 - a.length - b.length).fill('0');
  return [...a, ...fill, ...b].map((h) => h.toLowerCase().replace(/^0+(?=.)/, ''));
}

/** Coarse network prefix for session rows (ip_prefix <= 45 chars): IPv4 /24, IPv6 /48. */
export function ipPrefix(ip: string | undefined): string | null {
  if (ip === undefined) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped?.[1] !== undefined) return ipPrefix(mapped[1]);
  const groups = expandIpv6(ip);
  if (groups !== null) return `${groups.slice(0, 3).join(':')}::/48`;
  if (!isIPv4(ip)) return null;
  const o = ip.split('.');
  return `${o[0]}.${o[1]}.${o[2]}.0/24`;
}
