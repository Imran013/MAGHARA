import 'server-only';
import { generateToken } from '../shared';

// Generic token, hashing and network helpers live in `shared` (also used by the customer module).
export {
  emailLockId,
  emailPseudonym,
  generateToken,
  ipPrefix,
  normalizeEmail,
  sha256,
} from '../shared';

/**
 * Operator-issued reset links (`staff:recover --issue-reset-link`) are stored with purpose
 * `operator_password_reset` (migration 0004) and also carry this prefix inside the secret.
 * LEGACY: links issued before MG-070 were stored as `password_reset`; for those the prefix is what
 * binds the token to the operator path (`generateToken()` output is base32, no '-', and the hash
 * covers the whole string). Remove the legacy branch once such rows have expired (1 h TTL).
 */
export const OPERATOR_RESET_PREFIX = 'OP-';

export const generateOperatorResetToken = (): string =>
  `${OPERATOR_RESET_PREFIX}${generateToken()}`;
export const isOperatorResetToken = (token: string): boolean =>
  token.startsWith(OPERATOR_RESET_PREFIX);

/** Purposes a staff reset token may be stored under; the operator one needs no second factor. */
export const STAFF_RESET_PURPOSES = ['password_reset', 'operator_password_reset'] as const;

/**
 * True when a stored reset row is an operator link: the new purpose, or (LEGACY) a `password_reset`
 * row whose secret starts with `OP-`. Remove the legacy branch one release after first deploy, then
 * only `operator_password_reset` remains (tracked in HANDOFF follow-ups, MG-072).
 */
export const isOperatorResetRow = (purpose: string, token: string): boolean =>
  purpose === 'operator_password_reset' ||
  (purpose === 'password_reset' && isOperatorResetToken(token));
