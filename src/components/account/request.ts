import { classifyResponse, type ApiResult } from '@/components/forms/api';

export type AccountResult<T> = ApiResult<T> & { status: number };

/** Like `api` plus PATCH/DELETE, and keeps the status so 404/409 get their own message. */
export async function accountRequest<T = unknown>(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<AccountResult<T>> {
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
    return { ...(await classifyResponse<T>(response)), status: response.status };
  } catch {
    return { ok: false, failure: { kind: 'network' }, status: 0 };
  }
}
