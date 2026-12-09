import 'server-only';
import { STAFF_COOKIE } from './constants';

/** Value of cookie `name` from a `Cookie` header, or undefined. Never throws on malformed input. */
export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      const value = part.slice(eq + 1).trim();
      return value === '' ? undefined : value;
    }
  }
  return undefined;
}

export const readStaffCookie = (header: string | null): string | undefined =>
  readCookie(header, STAFF_COOKIE);

/**
 * `__Host-` requires Secure, Path=/ and no Domain (SEC-33). SameSite=Strict: the admin is never
 * entered from another site. Set only from route handlers.
 */
export function staffCookie(token: string, maxAgeSeconds: number): string {
  return `${STAFF_COOKIE}=${token}; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}; Path=/; Secure; HttpOnly; SameSite=Strict`;
}

/** Same attributes as the cookie it clears. */
export function clearStaffCookie(): string {
  return `${STAFF_COOKIE}=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict`;
}
