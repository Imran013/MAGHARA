import 'server-only';
import { AppError } from '../shared';

export const MAX_BODY_BYTES = 64 * 1024;
/** Container nesting limit for JSON bodies (SEC-11). */
export const MAX_JSON_DEPTH = 20;

const tooLarge = () => new AppError('payload-too-large', 'Request body is too large.');

/**
 * Reads the body with a running byte counter and aborts as soon as it passes `max`, whether or
 * not `Content-Length` was sent or told the truth (SEC-11). A malformed Content-Length is a 400.
 */
export async function readBodyBytes(
  request: Request,
  max: number = MAX_BODY_BYTES,
): Promise<Uint8Array> {
  const declared = request.headers.get('content-length');
  if (declared !== null) {
    if (!/^\d{1,15}$/.test(declared.trim())) {
      throw new AppError('malformed-request', 'Content-Length header is invalid.');
    }
    if (Number(declared) > max) throw tooLarge();
  }
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** Iterative (no recursion) nesting depth of a parsed JSON value; scalars are depth 0. */
export function jsonDepth(value: unknown): number {
  let max = 0;
  const stack: [unknown, number][] = [[value, 0]];
  while (stack.length > 0) {
    const [v, d] = stack.pop() as [unknown, number];
    if (v === null || typeof v !== 'object') continue;
    const depth = d + 1;
    if (depth > max) max = depth;
    for (const child of Array.isArray(v) ? v : Object.values(v)) stack.push([child, depth]);
  }
  return max;
}

export function isJsonContentType(header: string | null): boolean {
  return (header?.split(';', 1)[0] ?? '').trim().toLowerCase() === 'application/json';
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const raw = await readBodyBytes(request);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    throw new AppError('malformed-request', 'Request body is not valid JSON.');
  }
  if (jsonDepth(parsed) > MAX_JSON_DEPTH) {
    throw new AppError('malformed-request', 'Request body is nested too deeply.');
  }
  return parsed;
}
