import 'server-only';
import { z } from 'zod';
import { sanitizeText } from '../shared';

export interface TextOptions {
  max: number;
  min?: number;
  /** Keep `\n` (message fields). */
  multiline?: boolean;
}

/**
 * Free-text field (SEC-16): bounded before and after sanitising, NFC, control/bidi characters
 * removed, trimmed.
 */
export function zText(options: TextOptions) {
  const { max, min = 0, multiline = false } = options;
  return z
    .string()
    .max(max)
    .transform((v) => sanitizeText(v, { multiline }).trim())
    .pipe(z.string().min(min).max(max));
}

export const zSlug = z.string().regex(/^[a-z0-9-]{1,80}$/);
export const zId = z.uuid();
/** Integer quantity 1..max (strings, floats, negatives and huge values all fail). */
export const zQuantity = (max: number) => z.int().min(1).max(max);

/** Field names a storefront/customer request must never carry (SEC-17). */
const SERVER_OWNED =
  /^(?:price.*|.*Minor|total|discount|status|emailVerified|role|permissions|isTest|customerId)$/i;

/**
 * Request body schema for storefront/customer actors: strict (unknown keys -> 422) and refuses,
 * at definition time, any top-level server-owned field. Staff schemas use `z.strictObject`
 * directly. Throwing at module load makes a violation fail every test and the build.
 */
export function storefrontBody<S extends z.ZodRawShape>(shape: S) {
  for (const key of Object.keys(shape)) {
    if (SERVER_OWNED.test(key)) {
      throw new Error(`Storefront request schema must not accept server-owned field "${key}"`);
    }
  }
  return z.strictObject(shape);
}

const SECRET_FIELD = /password|totp|token.?hash|recovery|request.?hash|secret|payload/i;

/**
 * Explicit response DTO: copies only the listed keys, never spreads a row (SEC-17). Refuses to
 * list a secret-looking column.
 */
export function toDto<T extends object, K extends keyof T & string>(
  row: T,
  keys: readonly K[],
): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const key of keys) {
    if (SECRET_FIELD.test(key)) throw new Error(`DTO must not expose "${key}"`);
    out[key] = row[key];
  }
  return out;
}
