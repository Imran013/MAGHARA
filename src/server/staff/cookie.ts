import 'server-only';
import { readCookie } from '../shared';
import { STAFF_COOKIE } from './constants';

export { readCookie };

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
