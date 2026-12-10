import 'server-only';
import { hash, parseOptions, verify } from '@node-rs/argon2';
import { AppError } from './errors';
import { isCommonPassword } from './common-passwords';

/** Concurrent argon2 operations per realm (SEC-24); more get 503 with Retry-After. */
export const MAX_CONCURRENT_HASHES = 4;

/** Separate slot pools: storefront load must never starve staff sign-in. */
export type HashRealm = 'customer' | 'staff';

/**
 * SEC-24. argon2id (the library default), OWASP minimum cost; tune on the production host to
 * 100-250 ms per hash and record it. `needsRehash` upgrades stale hashes on login.
 */
export const ARGON2_PARAMS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

const inFlight: Record<HashRealm, number> = { customer: 0, staff: 0 };

/** Caps concurrent hash work: memory-hard hashing is a DoS lever (SEC-24). */
async function withSlot<T>(realm: HashRealm, work: () => Promise<T>): Promise<T> {
  if (inFlight[realm] >= MAX_CONCURRENT_HASHES) {
    throw new AppError('service-unavailable', 'The service is busy. Try again shortly.');
  }
  inFlight[realm] += 1;
  try {
    return await work();
  } finally {
    inFlight[realm] -= 1;
  }
}

/** NFKC before hashing (SEC-23); the password is never truncated or case-folded. */
const prepare = (password: string): string => password.normalize('NFKC');

export const hashPassword = (password: string, realm: HashRealm): Promise<string> =>
  withSlot(realm, () => hash(prepare(password), ARGON2_PARAMS));

export async function verifyPassword(
  phc: string,
  password: string,
  realm: HashRealm,
): Promise<boolean> {
  return withSlot(realm, async () => {
    try {
      return await verify(phc, prepare(password));
    } catch {
      return false; // malformed stored hash: treat as a mismatch, never as an error
    }
  });
}

let dummy: Promise<string> | undefined;
/** A real argon2id hash with the current parameters: unknown accounts pay the same cost. */
export function dummyHash(): Promise<string> {
  dummy ??= hash('maghara-dummy-password-never-valid', ARGON2_PARAMS);
  return dummy;
}

export function needsRehash(phc: string): boolean {
  try {
    const p = parseOptions(phc);
    return (
      p.memoryCost !== ARGON2_PARAMS.memoryCost ||
      p.timeCost !== ARGON2_PARAMS.timeCost ||
      p.parallelism !== ARGON2_PARAMS.parallelism
    );
  } catch {
    return true;
  }
}

export type PasswordProblem = 'too_short' | 'too_long' | 'context_word' | 'too_common';

/**
 * SEC-23 policy for a NEW password: `min`-128 code points after NFKC, no composition rules, not
 * built from context words, and not on the bundled offline common-password list (nothing is sent
 * to a third party). Staff use 12, customers 10.
 */
export function checkPasswordPolicy(
  password: string,
  context: { email: string; fullName?: string },
  min: number,
): PasswordProblem | null {
  const p = prepare(password);
  const length = [...p].length;
  if (length < min) return 'too_short';
  if (length > 128) return 'too_long';
  const lower = p.toLowerCase();
  const words = ['magara', 'mağara', 'maghara'];
  const local = (context.email.split('@')[0] ?? '').toLowerCase();
  if (local.length >= 4) words.push(local);
  for (const part of (context.fullName ?? '').toLowerCase().split(/\s+/)) {
    if (part.length >= 4) words.push(part);
  }
  if (words.some((w) => lower.includes(w))) return 'context_word';
  return isCommonPassword(p) ? 'too_common' : null;
}
