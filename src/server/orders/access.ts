import 'server-only';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { orderAccessTokens, orders } from '@/db/schema';
import type { Db } from '../context';
import { authenticateCustomer } from '../customer';
import { AppError, generateToken, readCookie, sha256 } from '../shared';

export const ORDER_ACCESS_COOKIE = '__Host-mg_oa';
/** `checkout` token lifetime (ADR-019). */
export const CHECKOUT_ACCESS_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Issues a `checkout` token and returns its cookie. Only the SHA-256 is stored (SEC-77). */
export async function issueCheckoutAccess(db: Db, orderId: string, now: Date): Promise<string> {
  const token = generateToken();
  await db.insert(orderAccessTokens).values({
    orderId,
    tokenHash: sha256(token),
    origin: 'checkout',
    expiresAt: new Date(now.getTime() + CHECKOUT_ACCESS_TTL_SECONDS * 1000),
    createdAt: now,
  });
  return `${ORDER_ACCESS_COOKIE}=${token}; Max-Age=${CHECKOUT_ACCESS_TTL_SECONDS}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}

async function customerIdOf(db: Db, cookieHeader: string | null, now: Date) {
  try {
    return (await authenticateCustomer(db, cookieHeader, now)).customerId;
  } catch (error) {
    if (error instanceof AppError && error.slug === 'unauthenticated') return undefined;
    throw error;
  }
}

async function holdsToken(
  db: Db,
  orderId: string,
  cookieHeader: string | null,
  now: Date,
  origin?: 'checkout',
) {
  const token = readCookie(cookieHeader, ORDER_ACCESS_COOKIE);
  if (token === undefined) return false;
  const [held] = await db
    .select({ id: orderAccessTokens.id })
    .from(orderAccessTokens)
    .where(
      and(
        eq(orderAccessTokens.tokenHash, sha256(token)),
        eq(orderAccessTokens.orderId, orderId),
        gt(orderAccessTokens.expiresAt, now),
        isNull(orderAccessTokens.revokedAt),
        origin ? eq(orderAccessTokens.origin, origin) : undefined,
      ),
    );
  return held !== undefined;
}

/**
 * The order, if the request owns it (customer session) or holds a live token bound to it. Everything
 * else, including an unknown number, is the same 404.
 */
export async function authorizedOrder(
  db: Db,
  orderNumber: string,
  cookieHeader: string | null,
  now: Date,
  /** Restricts the accepted token origin (payment retry: `checkout`). */
  tokenOrigin?: 'checkout',
) {
  const [order] = await db.select().from(orders).where(eq(orders.number, orderNumber));
  if (order) {
    const customerId = await customerIdOf(db, cookieHeader, now);
    if (customerId !== undefined && order.customerId === customerId) return order;
    if (await holdsToken(db, order.id, cookieHeader, now, tokenOrigin)) return order;
  }
  throw new AppError('not-found', 'Not found.');
}
