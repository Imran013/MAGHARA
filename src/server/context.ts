import 'server-only';
import type { Logger } from 'pino';
import type { Db } from '@/db/driver';
import type { Clock } from './shared/time';

export type Actor =
  | { readonly kind: 'anonymous' }
  | { readonly kind: 'customer'; readonly id: string }
  | { readonly kind: 'staff'; readonly id: string }
  | { readonly kind: 'system'; readonly name: string };

/** Authenticated staff session, resolved per request from the database (SEC-43). */
export interface StaffPrincipal {
  readonly userId: string;
  readonly sessionId: string;
  readonly email: string;
  readonly fullName: string;
  readonly role: { readonly id: string; readonly name: string; readonly isOwner: boolean };
  /** Effective permissions: the whole catalog for Owner (resolved in code), else the role's rows. */
  readonly permissions: ReadonlySet<string>;
  /** `null` while the session is partial (password verified, second factor pending). */
  readonly twoFactorVerifiedAt: Date | null;
  readonly expiresAt: Date;
  readonly absoluteExpiresAt: Date;
  readonly totpEnabled: boolean;
}

/** Authenticated customer session, resolved per request from the database. */
export interface CustomerPrincipal {
  readonly customerId: string;
  readonly sessionId: string;
  readonly email: string;
  readonly fullName: string;
  readonly phone: string | null;
  readonly emailVerified: boolean;
  readonly marketingConsent: boolean;
  readonly preferredLocale: string;
  readonly expiresAt: Date;
  readonly absoluteExpiresAt: Date;
}

/**
 * Per-unit-of-work context (request, job, test). `defineRoute` and the job runner always set `db`;
 * a route that declares `db: false` (health probes) gets a stub that throws on use.
 */
export interface Ctx {
  readonly actor: Actor;
  readonly requestId: string;
  readonly now: Clock;
  readonly logger: Logger;
  readonly db: Db;
  /** Set by `defineRoute` on `auth: 'staff'` routes after authentication and the permission check. */
  readonly staff?: StaffPrincipal;
  /** Set by `defineRoute` on `auth: 'customer'` routes after the session check. */
  readonly customer?: CustomerPrincipal;
}

export const ANONYMOUS: Actor = { kind: 'anonymous' };

export type { Db } from '@/db/driver';

/**
 * Database entry points for route handlers (src/app may not import `@/db` directly).
 * Loaded lazily so importing this file for types or ANONYMOUS stays cheap.
 */
export async function getDb(): Promise<Db> {
  return (await import('@/db/client')).getDb();
}

export async function checkDatabaseReadiness(): Promise<
  { ready: true } | { ready: false; reason: 'database_unreachable' | 'migrations_behind' }
> {
  const [{ checkReadiness }, db] = await Promise.all([import('@/db/ready'), getDb()]);
  return checkReadiness(db);
}
