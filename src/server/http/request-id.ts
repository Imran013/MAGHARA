import 'server-only';
const VALID_ID = /^[A-Za-z0-9._-]{8,64}$/;
const TRACEPARENT = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/;

/** Accept a well-formed inbound `x-request-id`, else generate one (never trust arbitrary text). */
export function resolveRequestId(headers: Headers): string {
  const inbound = headers.get('x-request-id');
  return inbound !== null && VALID_ID.test(inbound) ? inbound : crypto.randomUUID();
}

/** W3C trace id from `traceparent`, or undefined if absent/malformed. */
export function parseTraceId(headers: Headers): string | undefined {
  const m = TRACEPARENT.exec(headers.get('traceparent') ?? '');
  return m?.[1];
}
