import 'server-only';
import { z } from 'zod';

/**
 * Query string -> plain data for Zod. A key that appears once is a string; a repeated key becomes
 * an array of every value (never "last one wins"). Schemas therefore reject repeats for scalar
 * params (a string schema fails on an array) and opt in with `queryArray`. The result has no
 * prototype, so a `__proto__` key is an ordinary (unknown) key that strict schemas reject.
 */
export function searchParamsToObject(params: URLSearchParams): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = Object.create(null) as Record<
    string,
    string | string[]
  >;
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key);
    out[key] = all.length === 1 ? (all[0] as string) : all;
  }
  return out;
}

/** A parameter that may repeat (`?tag=a&tag=b`) or appear once; always yields an array. */
export function queryArray<T extends z.ZodType>(item: T, max: number) {
  return z.preprocess(
    (v) => (v === undefined || Array.isArray(v) ? v : [v]),
    z.array(item).max(max),
  );
}
