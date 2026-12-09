import 'server-only';
import list from './common-passwords.json';

/**
 * SEC-23 offline common/breached-password list (SecLists Pwdb_top-100000, MIT; see
 * THIRD_PARTY_NOTICES.md). Static data, no runtime network lookup. The Set is built lazily on
 * first use and compared after NFKC + lower-casing, so any case or compatibility form matches.
 */
export const COMMON_PASSWORD_COUNT: number = list.length;

let set: Set<string> | undefined;

export function isCommonPassword(password: string): boolean {
  set ??= new Set(list.map((p) => p.normalize('NFKC').toLowerCase()));
  return set.has(password.normalize('NFKC').toLowerCase());
}
