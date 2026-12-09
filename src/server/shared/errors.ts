import 'server-only';
/** Stable problem slugs (api-contracts.md §1). Clients branch on these, never on `detail`. */
export const PROBLEM_TYPES = {
  validation: { status: 422, title: 'Request validation failed' },
  'malformed-request': { status: 400, title: 'Malformed request' },
  unauthenticated: { status: 401, title: 'Authentication required' },
  forbidden: { status: 403, title: 'Forbidden' },
  'not-found': { status: 404, title: 'Not found' },
  conflict: { status: 409, title: 'Conflict' },
  'version-mismatch': { status: 412, title: 'Version mismatch' },
  'invalid-state-transition': { status: 409, title: 'Invalid state transition' },
  'idempotency-key-reused': { status: 422, title: 'Idempotency key reused' },
  'rate-limited': { status: 429, title: 'Too many requests' },
  'csrf-rejected': { status: 403, title: 'Request origin rejected' },
  'two-factor-required': { status: 401, title: 'Two-factor verification required' },
  'account-locked': { status: 429, title: 'Too many failed attempts' },
  'payload-too-large': { status: 413, title: 'Payload too large' },
  'unsupported-media-type': { status: 415, title: 'Unsupported media type' },
  'service-unavailable': { status: 503, title: 'Service unavailable' },
  internal: { status: 500, title: 'Internal server error' },
} as const;

export type ProblemSlug = keyof typeof PROBLEM_TYPES;

export interface FieldError {
  pointer: string;
  code: string;
  message: string;
}

/** Expected, client-safe failure. Anything else thrown is treated as a bug (500, no detail). */
export class AppError extends Error {
  readonly slug: ProblemSlug;
  readonly errors: readonly FieldError[] | undefined;
  /** Sent as `Retry-After` (429 and 503). */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    slug: ProblemSlug,
    detail: string,
    errors?: readonly FieldError[],
    options?: { retryAfterSeconds?: number },
  ) {
    super(detail);
    this.name = 'AppError';
    this.slug = slug;
    this.errors = errors;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export function assertNever(x: never): never {
  throw new Error(`Unexpected value: ${String(x)}`);
}
