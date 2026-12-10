import 'server-only';
import {
  ARGON2_PARAMS,
  checkPasswordPolicy,
  dummyHash,
  hashPassword as hashPasswordIn,
  needsRehash,
  verifyPassword as verifyPasswordIn,
  type PasswordProblem,
} from '../shared';

// Hashing lives in `shared` (also used by the customer module); staff keep their own policy.
export { ARGON2_PARAMS, dummyHash, needsRehash };

/** Staff hashing runs in its own slot pool (customer load cannot starve staff sign-in). */
export const hashPassword = (password: string): Promise<string> =>
  hashPasswordIn(password, 'staff');
export const verifyPassword = (phc: string, password: string): Promise<boolean> =>
  verifyPasswordIn(phc, password, 'staff');

export type { PasswordProblem };

/** SEC-23 policy for a NEW staff password: 12-128 code points (see `checkPasswordPolicy`). */
export function checkNewPassword(
  password: string,
  context: { email: string; fullName?: string },
): PasswordProblem | null {
  return checkPasswordPolicy(password, context, 12);
}
