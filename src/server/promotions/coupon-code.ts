import 'server-only';
/** Same shape the DB enforces (coupons_code_ck): upper-cased, trimmed, 3-40 of A-Z 0-9 _ -. */
const CODE_RE = /^[A-Z0-9_-]{3,40}$/;

/** Normalises user input for lookup against `coupons.code`; null when it cannot be a valid code. */
export function normalizeCouponCode(input: string): string | null {
  const code = input.trim().toUpperCase();
  return CODE_RE.test(code) ? code : null;
}
