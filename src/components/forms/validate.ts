import type { z } from 'zod';
import { fieldMessageKey, type FormKey } from './messages';

/** Field -> message key (namespace `forms`) for the first issue of each field. */
export type FieldErrors = Record<string, FormKey>;

/** Runs a contract schema over form input; the server stays the authority, this only saves a round trip. */
export function validateWith(
  schema: z.ZodType,
  input: unknown,
): { ok: true; data: unknown } | { ok: false; errors: FieldErrors } {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, data: result.data };
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (!field || field in errors) continue;
    // Contract refinements carry their reason as `message` (too_short, invalid_characters, ...).
    const code = issue.code === 'custom' ? issue.message : issue.code;
    errors[field] = fieldMessageKey(field, code);
  }
  return { ok: false, errors };
}
