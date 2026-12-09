import 'server-only';
import type { PermissionCode } from '@/db/seed/catalog';
import type { Db, StaffPrincipal } from '../context';
import { AppError } from '../shared';
import { STEP_UP_WINDOW_MS } from './constants';
import { readStaffCookie } from './cookie';
import { loadPrincipal } from './sessions';

export interface StaffAccess {
  /** Required permission; `'authenticated'` means a staff session and no specific permission. */
  readonly permission: PermissionCode | 'authenticated';
  /** Needs a TOTP verification not older than 10 minutes (SEC-42). */
  readonly stepUp?: boolean;
  /**
   * `full` (default): password and second factor verified. `partial`: only the 2FA endpoints.
   * `any`: logout.
   */
  readonly session?: 'full' | 'partial' | 'any';
}

/**
 * The single staff authentication and authorization check used by `defineRoute` (SEC-43). Default
 * deny: every failure throws an `AppError` and nothing is decided from the proxy alone.
 */
export async function authenticateStaff(
  db: Db,
  cookieHeader: string | null,
  now: Date,
  access: StaffAccess,
): Promise<StaffPrincipal> {
  const token = readStaffCookie(cookieHeader);
  const principal = token === undefined ? null : await loadPrincipal(db, token, now);
  if (!principal) throw new AppError('unauthenticated', 'Authentication required.');

  const kind = access.session ?? 'full';
  const partial = principal.twoFactorVerifiedAt === null;
  if (kind === 'full' && partial) {
    throw new AppError('two-factor-required', 'Two-factor verification required.');
  }
  if (kind === 'partial' && !partial) {
    throw new AppError('conflict', 'This session is already fully verified.');
  }
  if (kind !== 'full') return principal;

  if (access.permission !== 'authenticated' && !principal.permissions.has(access.permission)) {
    throw new AppError('forbidden', 'You do not have permission to do this.');
  }
  if (
    access.stepUp === true &&
    (principal.twoFactorVerifiedAt === null ||
      now.getTime() - principal.twoFactorVerifiedAt.getTime() > STEP_UP_WINDOW_MS)
  ) {
    throw new AppError('two-factor-required', 'Two-factor verification required.');
  }
  return principal;
}
