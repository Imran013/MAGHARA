import 'server-only';
import { createHmac } from 'node:crypto';
import pino, { type DestinationStream, type Logger } from 'pino';

/**
 * SEC-52. Two layers: pino `redact` for the well-known header paths, and a deep scrubber
 * (`formatters.log`) that handles any nesting depth, prefix families (`totp*`, `recipient*`),
 * pseudonymisation of emails/phones, query-string stripping and length capping.
 */
export const REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'headers.cookie',
  'headers["set-cookie"]',
  'password',
  'token',
  'authorization',
  'cookie',
];

const MAX_STRING = 200;
const MAX_DEPTH = 6;
const MAX_ITEMS = 100;
const REDACTED = '[REDACTED]';

// Keys are compared lower-cased with `_` and `-` removed.
const REDACT_EXACT = new Set([
  't',
  'code',
  'recoverycode',
  'authorization',
  'cookie',
  'setcookie',
  'address',
  'giftmessage',
  'sessionid',
  'otp',
  'signature',
  'pwd',
  'passwd',
]);
const REDACT_CONTAINS = /token|secret|password|apikey|credential/;
const REDACT_PREFIX = /^(?:totp|recipient)/;
const PSEUDONYM_SUFFIX = /(?:email|phone)$/;
const URL_KEYS = new Set(['url', 'uri', 'href', 'path', 'location', 'referer', 'referrer']);

function classify(key: string): 'redact' | 'pseudonym' | 'url' | 'plain' {
  const k = key.toLowerCase().replace(/[_-]/g, '');
  if (REDACT_PREFIX.test(k)) return 'redact';
  if (PSEUDONYM_SUFFIX.test(k)) return 'pseudonym';
  if (REDACT_EXACT.has(k) || REDACT_CONTAINS.test(k)) return 'redact';
  if (URL_KEYS.has(k)) return 'url';
  return 'plain';
}

/** Truncated HMAC-SHA256 of a normalised value: stable for correlation, not dictionary-reversible. */
export function pseudonymize(value: string, key: Uint8Array): string {
  const digest = createHmac('sha256', key).update(value.trim().toLowerCase()).digest('hex');
  return `h:${digest.slice(0, 16)}`;
}

const cap = (s: string): string => (s.length > MAX_STRING ? `${s.slice(0, MAX_STRING - 1)}…` : s);

function scrubValue(value: unknown, depth: number, hmacKey: Uint8Array | undefined): unknown {
  if (typeof value === 'string') return cap(value);
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Error || value instanceof Date) return value;
  if (depth >= MAX_DEPTH) return '[Truncated]';
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ITEMS).map((v) => scrubValue(v, depth + 1, hmacKey));
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return '[Binary]';
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const [k, v] of Object.entries(value)) {
    if (k === '__proto__') continue;
    const kind = classify(k);
    if (kind === 'redact') out[k] = REDACTED;
    else if (kind === 'pseudonym') {
      out[k] = typeof v === 'string' && hmacKey ? pseudonymize(v, hmacKey) : REDACTED;
    } else if (kind === 'url' && typeof v === 'string') {
      out[k] = cap(v.split(/[?#]/, 1)[0] ?? '');
    } else out[k] = scrubValue(v, depth + 1, hmacKey);
  }
  return out;
}

/** Scrubs a log object (exported for tests). */
export function scrubLogObject(
  obj: Record<string, unknown>,
  hmacKey?: Uint8Array,
): Record<string, unknown> {
  return scrubValue(obj, 0, hmacKey) as Record<string, unknown>;
}

const FRAME = /^at (?:.+ \()?[^()]+:\d+:\d+\)?$/;

/**
 * V8 puts `name: message` (possibly several lines) before the frames. A message line that looks
 * like a frame would pass the frame filter, so the header is removed first.
 */
function stackWithoutHeader(err: Error): string {
  const stack = err.stack ?? '';
  const header = err.message === '' ? err.name : `${err.name}: ${err.message}`;
  if (stack.startsWith(header)) return stack.slice(header.length);
  // Name or message changed after the stack was captured: drop every line the message contains.
  const messageLines = new Set(err.message.split('\n').map((l) => l.trim()));
  return stack
    .split('\n')
    .filter((l) => !messageLines.has(l.trim()))
    .join('\n');
}

/**
 * Error serializer: name, short code and stack frames only. `error.message` is free text that may
 * carry SQL, paths or secrets, so it is never logged; frames locate the bug without it.
 */
export function serializeError(err: unknown): Record<string, unknown> {
  if (!(err instanceof Error)) return { type: 'NonError' };
  const frames = stackWithoutHeader(err)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => FRAME.test(l))
    .slice(0, 15)
    .map((l) => l.slice(0, 300));
  const code = (err as { code?: unknown }).code;
  return {
    type: /^[A-Za-z0-9_$.]{1,60}$/.test(err.name) ? err.name : 'Error',
    ...(typeof code === 'string' && /^[A-Z0-9_]{2,40}$/.test(code) ? { code } : {}),
    stack: frames.join('\n'),
  };
}

export interface LoggerOptions {
  /** Decoded `LOG_HMAC_KEY`. Without it emails/phones are fully redacted instead of pseudonymised. */
  hmacKey?: Uint8Array | undefined;
}

export function createLogger(
  level: string,
  destination?: DestinationStream,
  options: LoggerOptions = {},
): Logger {
  return pino(
    {
      level,
      base: { app: 'maghara' },
      redact: { paths: [...REDACT_PATHS], censor: REDACTED },
      serializers: { err: serializeError, error: serializeError },
      formatters: { log: (obj) => scrubLogObject(obj, options.hmacKey) },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    destination,
  );
}
