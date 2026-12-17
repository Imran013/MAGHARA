import 'server-only';

/** SEC-33: `__Host-` cookie, SameSite=Lax (the storefront is entered from other sites). */
export const CUSTOMER_COOKIE = '__Host-mg_session';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** SEC-34: idle 30 d sliding (renewed once less than 15 d remain), absolute 90 d. */
export const CUSTOMER_IDLE_MS = 30 * DAY;
export const CUSTOMER_RENEW_BELOW_MS = 15 * DAY;
export const CUSTOMER_ABSOLUTE_MS = 90 * DAY;
/** `last_seen_at` is written at most once per minute (SEC-34). */
export const TOUCH_INTERVAL_MS = MINUTE;

/** SEC-26: 5 failures per normalised email in 15 minutes lock that email for 15 minutes. */
export const LOCK_THRESHOLD = 5;
export const LOCK_WINDOW_MS = 15 * MINUTE;
export const LOCK_DURATION_MS = 15 * MINUTE;
/** SEC-26: login 10/min per IP (confirm endpoints share the same per-minute IP budget). */
export const IP_LIMIT = 10;
export const IP_WINDOW_MS = MINUTE;

/** api-contracts section 3: register, reset request, verify resend: 5/hour per IP and per email. */
export const HOURLY_LIMIT = 5;
export const HOURLY_WINDOW_MS = 60 * MINUTE;
/** Verification resend is also limited to 1/min per account. */
export const RESEND_ACCOUNT_WINDOW_MS = MINUTE;

/** SEC-30 / SEC-29: verification token 24 h, reset token 1 h, both single use. */
export const VERIFY_TTL_MS = 24 * 60 * MINUTE;
export const RESET_TTL_MS = 60 * MINUTE;

/** Password change: 5 attempts per account in 15 minutes, right or wrong (bounds guessing). */
export const PASSWORD_CHANGE_LIMIT = 5;
export const PASSWORD_CHANGE_WINDOW_MS = 15 * MINUTE;

/** S7.1 email change: link valid 24 h; 5 starts per account in 15 minutes, right or wrong password. */
export const EMAIL_CHANGE_TTL_MS = 24 * 60 * MINUTE;
export const EMAIL_CHANGE_LIMIT = 5;
export const EMAIL_CHANGE_WINDOW_MS = 15 * MINUTE;

/** S7.1: saved addresses per customer (the `limit_addresses` trigger is the backstop). */
export const MAX_ADDRESSES = 10;

/** SEC-23: customer passwords are 10-128 code points. */
export const CUSTOMER_PASSWORD_MIN = 10;

/**
 * Version of the terms text and privacy notice shown at registration (ADR-021). Server-owned, never
 * taken from the client; bump it with the text. Max 40 chars (DB CHECK).
 */
export const TERMS_VERSION = '2026-12-01';

/**
 * Version of the privacy notice text shown beside the marketing choice; stored on
 * `consent_record.notice_version`. Server-owned, bump it with the notice text. Max 40 chars.
 */
export const PRIVACY_NOTICE_VERSION = '2026-12-01';
