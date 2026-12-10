import 'server-only';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { customerSessions, customers } from '@/db/schema';
import type { CustomerPrincipal, Db } from '../context';
import { generateToken, ipPrefix, sha256 } from '../shared';
import {
  CUSTOMER_ABSOLUTE_MS,
  CUSTOMER_IDLE_MS,
  CUSTOMER_RENEW_BELOW_MS,
  TOUCH_INTERVAL_MS,
} from './constants';

export interface SessionClient {
  readonly ip?: string | undefined;
  readonly userAgent?: string | undefined;
}

export interface CreatedCustomerSession {
  readonly id: string;
  /** The raw token: goes into the cookie, never into the database. */
  readonly token: string;
  readonly expiresAt: Date;
  readonly absoluteExpiresAt: Date;
  /** Cookie Max-Age: equals the absolute server-side limit. */
  readonly maxAgeSeconds: number;
}

/** Creates a session with a fresh token; pre-authentication cookie values are never adopted. */
export async function createCustomerSession(
  db: Db,
  input: { customerId: string; now: Date; client?: SessionClient },
): Promise<CreatedCustomerSession> {
  const { customerId, now } = input;
  const token = generateToken();
  const absoluteExpiresAt = new Date(now.getTime() + CUSTOMER_ABSOLUTE_MS);
  const expiresAt = new Date(
    Math.min(now.getTime() + CUSTOMER_IDLE_MS, absoluteExpiresAt.getTime()),
  );
  const ua = input.client?.userAgent;
  const [row] = await db
    .insert(customerSessions)
    .values({
      customerId,
      tokenHash: sha256(token),
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      absoluteExpiresAt,
      ipPrefix: ipPrefix(input.client?.ip),
      userAgentHash: ua ? sha256(ua) : null,
    })
    .returning({ id: customerSessions.id });
  if (!row) throw new Error('session insert returned no row');
  return {
    id: row.id,
    token,
    expiresAt,
    absoluteExpiresAt,
    maxAgeSeconds: Math.floor((absoluteExpiresAt.getTime() - now.getTime()) / 1000),
  };
}

/** Revokes the session a cookie token points to (logout, rotation); true when a live one was revoked. */
export async function revokeCustomerByToken(
  db: Db,
  token: string,
  now: Date,
): Promise<{ customerId: string; sessionId: string } | null> {
  const [row] = await db
    .update(customerSessions)
    .set({ revokedAt: now })
    .where(and(eq(customerSessions.tokenHash, sha256(token)), isNull(customerSessions.revokedAt)))
    .returning({ customerId: customerSessions.customerId, sessionId: customerSessions.id });
  return row ?? null;
}

/** Revokes every live session of a customer (logout-all, password reset). */
export async function revokeAllCustomerSessions(
  db: Db,
  customerId: string,
  now: Date,
  exceptSessionId?: string,
): Promise<void> {
  await db
    .update(customerSessions)
    .set({ revokedAt: now })
    .where(
      and(
        eq(customerSessions.customerId, customerId),
        isNull(customerSessions.revokedAt),
        ...(exceptSessionId ? [ne(customerSessions.id, exceptSessionId)] : []),
      ),
    );
}

/**
 * Resolves a cookie token to a principal, or null when the session is unknown, revoked, idle- or
 * absolute-expired, or the customer is not `active`. Looked up by hash only (SEC-32).
 */
export async function loadCustomerPrincipal(
  db: Db,
  token: string,
  now: Date,
): Promise<CustomerPrincipal | null> {
  const [row] = await db
    .select({
      sessionId: customerSessions.id,
      lastSeenAt: customerSessions.lastSeenAt,
      expiresAt: customerSessions.expiresAt,
      absoluteExpiresAt: customerSessions.absoluteExpiresAt,
      revokedAt: customerSessions.revokedAt,
      customerId: customers.id,
      email: customers.email,
      fullName: customers.fullName,
      phone: customers.phone,
      emailVerifiedAt: customers.emailVerifiedAt,
      marketingConsent: customers.marketingConsent,
      preferredLocale: customers.preferredLocale,
      status: customers.status,
    })
    .from(customerSessions)
    .innerJoin(customers, eq(customers.id, customerSessions.customerId))
    .where(eq(customerSessions.tokenHash, sha256(token)));
  if (!row) return null;
  const t = now.getTime();
  if (
    row.revokedAt !== null ||
    row.expiresAt.getTime() <= t ||
    row.absoluteExpiresAt.getTime() <= t ||
    row.status !== 'active'
  ) {
    return null;
  }

  let expiresAt = row.expiresAt;
  if (t - row.lastSeenAt.getTime() >= TOUCH_INTERVAL_MS) {
    // Sliding idle expiry: renewed only once less than 15 d remain, never past the absolute limit.
    if (row.expiresAt.getTime() - t < CUSTOMER_RENEW_BELOW_MS) {
      expiresAt = new Date(Math.min(t + CUSTOMER_IDLE_MS, row.absoluteExpiresAt.getTime()));
    }
    await db
      .update(customerSessions)
      .set({ lastSeenAt: now, expiresAt })
      .where(and(eq(customerSessions.id, row.sessionId), isNull(customerSessions.revokedAt)));
  }
  return {
    customerId: row.customerId,
    sessionId: row.sessionId,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone,
    emailVerified: row.emailVerifiedAt !== null,
    marketingConsent: row.marketingConsent,
    preferredLocale: row.preferredLocale,
    expiresAt,
    absoluteExpiresAt: row.absoluteExpiresAt,
  };
}
