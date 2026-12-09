import 'server-only';

export interface PgViolation {
  readonly code: string;
  readonly message: string;
  readonly constraint: string | undefined;
}

/** Walks `cause` chains (Drizzle wraps driver errors) looking for a SQLSTATE, message and constraint. */
export function pgViolation(error: unknown): PgViolation | undefined {
  for (let e: unknown = error, i = 0; e && typeof e === 'object' && i < 5; i++) {
    const { code, message, cause, constraint } = e as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
      constraint?: unknown;
    };
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
      return {
        code,
        message: typeof message === 'string' ? message : '',
        constraint: typeof constraint === 'string' ? constraint : undefined,
      };
    }
    e = cause;
  }
  return undefined;
}

/** True for a unique violation (23505) of the named constraint. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  const v = pgViolation(error);
  return v?.code === '23505' && (v.constraint === constraint || v.message.includes(constraint));
}
