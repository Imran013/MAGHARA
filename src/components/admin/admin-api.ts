// Client fetch for the staff admin JSON API. Reads only the status, `retry-after`, the problem slug
// (the last segment of `type`) and `errors[].pointer/code`. Never reads `detail` or `title` (LES-style
// rule shared with components/forms/api.ts).

export type AdminMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface AdminFailure {
  ok: false;
  /** HTTP status; 0 when the request never reached the server. */
  status: number;
  /** Problem slug such as `forbidden`, `conflict`, `validation`; `network` for transport errors. */
  slug: string;
  /** Field name -> server error code (from `errors[]`). */
  fields: Record<string, string>;
  retryAfter?: number;
}

export type AdminResult<T> = { ok: true; status: number; data: T } | AdminFailure;

export type FailureKind =
  | 'session'
  | 'twoFactor'
  | 'restricted'
  | 'forbidden'
  | 'version'
  | 'rate'
  | 'validation'
  | 'network'
  | 'server';

const PROBLEMS = '/problems/';

/** `https://host/problems/<slug>` -> `<slug>`; anything else is treated as an internal failure. */
export function problemSlug(type: unknown): string {
  if (typeof type !== 'string') return 'internal';
  const at = type.lastIndexOf(PROBLEMS);
  return at === -1 ? 'internal' : type.slice(at + PROBLEMS.length);
}

/** Field name (last JSON pointer segment) -> code; the first code per field wins. */
export function fieldCodes(problem: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const errors = (problem as { errors?: unknown } | null)?.errors;
  if (!Array.isArray(errors)) return out;
  for (const item of errors) {
    const { pointer, code } = (item ?? {}) as { pointer?: unknown; code?: unknown };
    if (typeof pointer !== 'string' || typeof code !== 'string') continue;
    const field = pointer.split('/').pop() ?? '';
    if (field && !(field in out)) out[field] = code;
  }
  return out;
}

/** Maps a failure to the message family the UI shows. */
export function failureKind(failure: AdminFailure): FailureKind {
  if (failure.status === 0 || failure.slug === 'network') return 'network';
  if (failure.slug === 'unauthenticated') return 'session';
  if (failure.slug === 'two-factor-required') return 'twoFactor';
  if (failure.status === 429 || failure.slug === 'rate-limited') return 'rate';
  if (failure.slug === 'version-mismatch') return 'version';
  if (failure.slug === 'conflict' || failure.slug === 'invalid-state-transition') {
    return 'restricted';
  }
  if (failure.slug === 'forbidden') return 'forbidden';
  if (failure.status === 422 || failure.slug === 'validation') return 'validation';
  return 'server';
}

export interface AdminCallOptions {
  body?: unknown;
  /** Version for `If-Match` (optimistic concurrency). */
  ifMatch?: number;
  /** UUID for `Idempotency-Key` (required by invitations). */
  idempotencyKey?: string;
}

export async function adminFetch<T = unknown>(
  method: AdminMethod,
  path: string,
  options: AdminCallOptions = {},
): Promise<AdminResult<T>> {
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.ifMatch !== undefined) headers['if-match'] = `"${options.ifMatch}"`;
    if (options.idempotencyKey !== undefined) headers['idempotency-key'] = options.idempotencyKey;
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    if (response.ok) {
      const data = response.status === 204 ? null : await response.json().catch(() => null);
      return { ok: true, status: response.status, data: data as T };
    }
    const problem = (await response.json().catch(() => null)) as { type?: unknown } | null;
    const seconds = Number(response.headers.get('retry-after'));
    return {
      ok: false,
      status: response.status,
      slug: problemSlug(problem?.type),
      fields: fieldCodes(problem),
      ...(Number.isFinite(seconds) && seconds > 0 ? { retryAfter: seconds } : {}),
    };
  } catch {
    return { ok: false, status: 0, slug: 'network', fields: {} };
  }
}
