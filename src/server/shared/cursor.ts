import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Opaque, tamper-safe pagination cursors (api-design-standards section 5): base64url(JSON) plus an
 * HMAC-SHA256 tag over `scope` and the payload. The scope binds a cursor to one endpoint and one
 * filter set, so a cursor cannot be replayed against another listing.
 */
const tag = (key: Uint8Array, scope: string, payload: string): Buffer =>
  createHmac('sha256', key).update(scope).update('\0').update(payload).digest();

export function signCursor(key: Uint8Array, scope: string, values: readonly string[]): string {
  const payload = Buffer.from(JSON.stringify(values), 'utf8').toString('base64url');
  return `${payload}.${tag(key, scope, payload).toString('base64url')}`;
}

/** The cursor values, or null when the text is malformed, forged or from another scope. */
export function verifyCursor(
  key: Uint8Array,
  scope: string,
  cursor: string,
): readonly string[] | null {
  const [payload, mac, extra] = cursor.split('.');
  if (payload === undefined || mac === undefined || extra !== undefined) return null;
  const given = Buffer.from(mac, 'base64url');
  // Node decodes base64url leniently (spare low bits, stray characters); require the canonical text.
  if (given.toString('base64url') !== mac) return null;
  const expected = tag(key, scope, payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const values: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Array.isArray(values) && values.every((v) => typeof v === 'string')
      ? (values as string[])
      : null;
  } catch {
    return null;
  }
}
