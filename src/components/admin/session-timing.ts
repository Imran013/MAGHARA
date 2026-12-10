// Staff session timing for the expiry dialog. Pure: callers pass `now` and the deadline in epoch ms.

/** Warning starts this long before the deadline (docs/design/pages/admin-shell.md: 2 minutes). */
export const SESSION_WARNING_LEAD_MS = 2 * 60 * 1000;

export type SessionPhase = 'ok' | 'warning' | 'expired';

export function sessionPhase(nowMs: number, deadlineMs: number): SessionPhase {
  if (nowMs >= deadlineMs) return 'expired';
  if (deadlineMs - nowMs <= SESSION_WARNING_LEAD_MS) return 'warning';
  return 'ok';
}

/**
 * The effective deadline is the earlier of the idle expiry and the absolute limit: extending the idle
 * window cannot pass the absolute limit. Invalid timestamps yield null (the caller treats it as signed out).
 */
export function effectiveDeadline(expiresAt: string, absoluteExpiresAt: string): number | null {
  const idle = Date.parse(expiresAt);
  const absolute = Date.parse(absoluteExpiresAt);
  if (Number.isNaN(idle) || Number.isNaN(absolute)) return null;
  return Math.min(idle, absolute);
}

/**
 * Same-origin admin path for the `next` parameter after sign-in. Anything that is not a plain path
 * under /admin (protocol-relative, absolute URLs, backslashes, control characters) falls back to /admin.
 */
export function safeNextPath(value: string | null | undefined): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) return '/admin';
  if (!value.startsWith('/admin') || value.startsWith('//')) return '/admin';
  if (/[\\\p{Cc}]/u.test(value)) return '/admin';
  if (value !== '/admin' && !value.startsWith('/admin/') && !value.startsWith('/admin?')) {
    return '/admin';
  }
  return value;
}
