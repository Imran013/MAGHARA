import 'server-only';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { orderAccessTokens, orders } from '@/db/schema';
import type { Db } from '../context';
import { authenticateCustomer } from '../customer';
import { AppError, generateToken, readCookie, sha256 } from '../shared';

export const ORDER_ACCESS_COOKIE = '__Host-mg_oa';
/** `checkout` token lifetime (ADR-019). */
export const CHECKOUT_ACCESS_TTL_SECONDS = 7 * 24 * 60 * 60;
/** `lookup` token lifetime (ADR-019). */
export const LOOKUP_ACCESS_TTL_SECONDS = 60 * 60;

async function issueAccess(
  db: Db,
  orderId: string,
  origin: 'checkout' | 'lookup',
  ttlSeconds: number,
  now: Date,
): Promise<string> {
  const token = generateToken();
  await db.insert(orderAccessTokens).values({
    orderId,
    tokenHash: sha256(token),
    origin,
    expiresAt: new Date(now.getTime() + ttlSeconds * 1000),
    createdAt: now,
  });
  return `${ORDER_ACCESS_COOKIE}=${token}; Max-Age=${ttlSeconds}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}

/** Issues a `checkout` token and returns its cookie. Only the SHA-256 is stored (SEC-77). */
export const issueCheckoutAccess = (db: Db, orderId: string, now: Date): Promise<string> =>
  issueAccess(db, orderId, 'checkout', CHECKOUT_ACCESS_TTL_SECONDS, now);

/** Issues a `lookup` token (masked view only). The caller has already matched the contact. */
export const issueLookupAccess = (db: Db, orderId: string, now: Date): Promise<string> =>
  issueAccess(db, orderId, 'lookup', LOOKUP_ACCESS_TTL_SECONDS, now);

async function customerIdOf(db: Db, cookieHeader: string | null, now: Date) {
  try {
    return (await authenticateCustomer(db, cookieHeader, now)).customerId;
  } catch (error) {
    if (error instanceof AppError && error.slug === 'unauthenticated') return undefined;
    throw error;
  }
}

/** Origin of the request's live token for this order, or undefined. */
async function tokenOriginOf(db: Db, orderId: string, cookieHeader: string | null, now: Date) {
  const token = readCookie(cookieHeader, ORDER_ACCESS_COOKIE);
  if (token === undefined) return undefined;
  const [held] = await db
    .select({ origin: orderAccessTokens.origin })
    .from(orderAccessTokens)
    .where(
      and(
        eq(orderAccessTokens.tokenHash, sha256(token)),
        eq(orderAccessTokens.orderId, orderId),
        gt(orderAccessTokens.expiresAt, now),
        isNull(orderAccessTokens.revokedAt),
      ),
    );
  return held?.origin;
}

/**
 * The order, if the request owns it (customer session) or holds a live token bound to it. Everything
 * else, including an unknown number, is the same 404. `full` is false for `lookup` tokens, which
 * only get the masked view.
 */
export async function orderAccess(
  db: Db,
  orderNumber: string,
  cookieHeader: string | null,
  now: Date,
) {
  const [order] = await db.select().from(orders).where(eq(orders.number, orderNumber));
  if (order) {
    const customerId = await customerIdOf(db, cookieHeader, now);
    if (customerId !== undefined && order.customerId === customerId) return { order, full: true };
    const origin = await tokenOriginOf(db, order.id, cookieHeader, now);
    if (origin !== undefined) return { order, full: origin === 'checkout' };
  }
  throw new AppError('not-found', 'Not found.');
}

export async function authorizedOrder(
  db: Db,
  orderNumber: string,
  cookieHeader: string | null,
  now: Date,
  /** Restricts token access to `checkout` tokens (payment retry). */
  tokenOrigin?: 'checkout',
) {
  const { order, full } = await orderAccess(db, orderNumber, cookieHeader, now);
  if (tokenOrigin === 'checkout' && !full) throw new AppError('not-found', 'Not found.');
  return order;
}
