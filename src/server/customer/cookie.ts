import 'server-only';
import { readCookie } from '../shared';
import { CUSTOMER_COOKIE } from './constants';

export const readCustomerCookie = (header: string | null): string | undefined =>
  readCookie(header, CUSTOMER_COOKIE);

/** `__Host-` requires Secure, Path=/ and no Domain (SEC-33). Set only from route handlers. */
export function customerCookie(token: string, maxAgeSeconds: number): string {
  return `${CUSTOMER_COOKIE}=${token}; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}

/** Same attributes as the cookie it clears. */
export function clearCustomerCookie(): string {
  return `${CUSTOMER_COOKIE}=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax`;
}
