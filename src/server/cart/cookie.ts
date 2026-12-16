import 'server-only';
import { readCookie } from '../shared';

export const CART_COOKIE = '__Host-mg_cart';
/** Guest cart lifetime (Q-15), refreshed on every write. */
export const CART_TTL_SECONDS = 30 * 24 * 60 * 60;

export const readCartCookie = (header: string | null): string | undefined =>
  readCookie(header, CART_COOKIE);

export const cartCookie = (token: string): string =>
  `${CART_COOKIE}=${token}; Max-Age=${CART_TTL_SECONDS}; Path=/; Secure; HttpOnly; SameSite=Lax`;

export const clearCartCookie = (): string =>
  `${CART_COOKIE}=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax`;
