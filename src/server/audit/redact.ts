import 'server-only';

/**
 * SEC-49: audit rows never hold password hashes, TOTP secrets, token hashes, recovery codes,
 * cookies or raw payloads. Two layers: callers list the keys they want (`pickAllowed`, an
 * allowlist), and `redactAuditPayload` drops anything secret-looking from whatever is left.
 */
const FORBIDDEN_KEY =
  /pass(?:word|wd)|hash|secret|token|totp|otp|recovery|cookie|authorization|credential|apikey|signature|^code$/i;
const SECRET_VALUE = /^\$argon2|^Bearer\s/i;
const MAX_DEPTH = 6;
const MAX_ITEMS = 100;
const MAX_STRING = 500;

export function redactAuditPayload(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') {
    if (SECRET_VALUE.test(value)) return undefined;
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING - 1)}…` : value;
  }
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return undefined;
  if (depth >= MAX_DEPTH) return '[Truncated]';
  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ITEMS)
      .map((v) => redactAuditPayload(v, depth + 1))
      .filter((v) => v !== undefined);
  }
  // Plain object (JSON for jsonb); `__proto__` is skipped below so assignment cannot touch the prototype.
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (key === '__proto__' || FORBIDDEN_KEY.test(key)) continue;
    const cleaned = redactAuditPayload(v, depth + 1);
    if (cleaned !== undefined) out[key] = cleaned;
  }
  return out;
}

/** Copies only the listed keys of `record`. Listing a secret-looking key is a programming error. */
export function pickAllowed<T extends object, K extends keyof T & string>(
  record: T,
  allow: readonly K[],
): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const key of allow) {
    if (FORBIDDEN_KEY.test(key)) throw new Error(`Audit allowlist must not contain "${key}"`);
    if (key in record) out[key] = record[key];
  }
  return out;
}
