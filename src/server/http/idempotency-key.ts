import 'server-only';
import { AppError } from '../shared';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const headerError = (code: string) =>
  new AppError('validation', 'Request validation failed.', [
    { pointer: '/headers/idempotency-key', code, message: 'Başlıq düzgün deyil.' },
  ]);

/** `Idempotency-Key` (UUID), required on side-effecting POSTs that declare it (api-contracts section 1). */
export function idempotencyKey(request: Request): string {
  const raw = request.headers.get('idempotency-key');
  if (raw === null) throw headerError('required');
  const key = raw.trim();
  if (!UUID.test(key)) throw headerError('invalid_format');
  return key.toLowerCase();
}
