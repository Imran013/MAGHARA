import 'server-only';
import type { Ctx, StaffPrincipal } from '../context';
import { AppError } from '../shared';
import type { AuthRequest } from '../staff';

/** Audit/session metadata of the current request. */
export function requestMeta(ctx: Ctx, request: Request, ip: string | undefined): AuthRequest {
  return {
    now: ctx.now(),
    requestId: ctx.requestId,
    ip,
    userAgent: request.headers.get('user-agent') ?? undefined,
  };
}

export function staffOf(ctx: Ctx): StaffPrincipal {
  if (!ctx.staff) throw new AppError('unauthenticated', 'Authentication required.');
  return ctx.staff;
}

const headerError = (pointer: string, code: string) =>
  new AppError('validation', 'Request validation failed.', [
    { pointer, code, message: 'Başlıq düzgün deyil.' },
  ]);

/** `If-Match: "<version>"` (weak validators and bare numbers tolerated); required on PATCH/DELETE. */
export function ifMatchVersion(request: Request): number {
  const raw = request.headers.get('if-match');
  if (raw === null) throw headerError('/headers/if-match', 'required');
  const m = /^(?:W\/)?"?(\d{1,9})"?$/.exec(raw.trim());
  if (!m?.[1]) throw headerError('/headers/if-match', 'invalid_format');
  return Number(m[1]);
}

export const etag = (version: number): string => `"${version}"`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `Idempotency-Key` (UUID), required on side-effecting POSTs that declare it (api-contracts section 1). */
export function idempotencyKey(request: Request): string {
  const raw = request.headers.get('idempotency-key');
  if (raw === null) throw headerError('/headers/idempotency-key', 'required');
  const key = raw.trim();
  if (!UUID.test(key)) throw headerError('/headers/idempotency-key', 'invalid_format');
  return key.toLowerCase();
}
