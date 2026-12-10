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
 * Operator-issued reset links (`staff:recover --issue-reset-link`) carry this prefix inside the
 * secret. `auth_tokens.purpose` is a closed DB set, so the prefix is what binds the token to the
 * operator path: `generateToken()` output is base32 (no '-'), so a self-service mailed token can
 * never start with it, and the hash covers the whole string, so it cannot be added afterwards.
 */
export const OPERATOR_RESET_PREFIX = 'OP-';

export const generateOperatorResetToken = (): string =>
  `${OPERATOR_RESET_PREFIX}${generateToken()}`;
export const isOperatorResetToken = (token: string): boolean =>
  token.startsWith(OPERATOR_RESET_PREFIX);
