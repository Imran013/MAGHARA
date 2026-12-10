// Client-side calls to /api/v1 (no Server Actions, ADR-004). Same-origin fetch: the browser adds the
// `Origin` header the CSRF guard requires. Responses are RFC 9457 problems; only `status`, the
// `retry-after` header and `errors[].pointer/code` are read, never `detail` or `title`.

export type Failure =
  | { kind: 'field'; fields: Record<string, string> }
  | { kind: 'unauthenticated' }
  | { kind: 'rate'; minutes?: number }
  | { kind: 'server' }
  | { kind: 'network' };

export type ApiResult<T> = { ok: true; data: T } | { ok: false; failure: Failure };

function fieldsOf(problem: unknown): Record<string, string> {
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

export async function classifyResponse<T>(response: Response): Promise<ApiResult<T>> {
  if (response.ok) {
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    return { ok: true, data: data as T };
  }
  if (response.status === 401) return { ok: false, failure: { kind: 'unauthenticated' } };
  if (response.status === 429) {
    const seconds = Number(response.headers.get('retry-after'));
    return {
      ok: false,
      failure: {
        kind: 'rate',
        ...(Number.isFinite(seconds) && seconds > 0 ? { minutes: Math.ceil(seconds / 60) } : {}),
      },
    };
  }
  if (response.status === 422) {
    const fields = fieldsOf(await response.json().catch(() => null));
    if (Object.keys(fields).length > 0) return { ok: false, failure: { kind: 'field', fields } };
  }
  return { ok: false, failure: { kind: 'server' } };
}

export async function api<T = unknown>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<ApiResult<T>> {
  try {
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return await classifyResponse<T>(response);
  } catch {
    return { ok: false, failure: { kind: 'network' } };
  }
}
