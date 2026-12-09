import 'server-only';

/** Cookie name never changes per environment (secure-session-auth). */
export const STAFF_COOKIE = '__Host-mg_staff';

const MINUTE = 60_000;
/** Session lifetimes (SEC-34). Fixed by ADR-005; handlers never pick their own. */
export const STAFF_IDLE_MS = 30 * MINUTE;
export const STAFF_ABSOLUTE_MS = 12 * 60 * MINUTE;
/** Password verified, second factor pending. */
export const STAFF_PARTIAL_MS = 5 * MINUTE;
/** A step-up route needs a TOTP verification not older than this (SEC-42). */
export const STEP_UP_WINDOW_MS = 10 * MINUTE;
/** `last_seen_at` is written at most once per minute (SEC-34). */
export const TOUCH_INTERVAL_MS = MINUTE;
/** Concurrent full staff sessions; a fourth revokes the oldest (SEC-36). */
export const MAX_STAFF_SESSIONS = 3;

/** Lockout: 5 failures per normalised email in 15 minutes lock that email for 15 minutes (SEC-38). */
export const LOCK_THRESHOLD = 5;
export const LOCK_WINDOW_MS = 15 * MINUTE;
export const LOCK_DURATION_MS = 15 * MINUTE;
/** Per-IP limit shared by login, TOTP, step-up and recovery (api-contracts section 3). */
export const IP_LIMIT = 5;
export const IP_WINDOW_MS = MINUTE;
/** Failed second-factor attempts that invalidate a partial session (SEC-39). */
export const PARTIAL_ATTEMPT_LIMIT = 5;

export const INVITE_TTL_MS = 72 * 60 * MINUTE;

/** Staff password reset (SEC-29, SEC-41 d): 1 h single-use token; 5 requests/hour per IP and per email. */
export const RESET_TTL_MS = 60 * MINUTE;
export const RESET_REQUEST_LIMIT = 5;
export const RESET_REQUEST_WINDOW_MS = 60 * MINUTE;

/** TOTP (RFC 6238): SHA-1, 6 digits, 30 s, +-1 step (SEC-39). */
export const TOTP_PERIOD_S = 30;
export const TOTP_DIGITS = 6;
export const TOTP_SKEW_STEPS = 1;
export const TOTP_ISSUER = 'MAGHARA';
export const RECOVERY_CODE_COUNT = 10;

/** Concurrent argon2 operations (SEC-24); more get 503 with Retry-After. */
export const MAX_CONCURRENT_HASHES = 4;
