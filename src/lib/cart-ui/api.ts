// Client calls to the cart, delivery, checkout and order APIs (api-contracts.md 5.6, 5.7). Unlike the
// form helper, it keeps the problem type and field errors: 409 answers are told apart by type.
import type { Cart, CartLineCreateBody } from '@/contracts/cart';
import type { Locale } from '@/contracts/locales';

export type Result<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      /** 0 = the request never completed. */
      status: number;
      /** Last segment of the problem `type` URI, e.g. `cart-changed`. */
      problem: string | null;
      errors: readonly { pointer: string; code: string }[];
    };

export async function call<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Result<T>> {
  try {
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await res.json().catch(() => null)) as {
      type?: unknown;
      errors?: unknown;
    } | null;
    if (res.ok && json !== null) return { ok: true, data: json as T };
    return {
      ok: false,
      status: res.status,
      problem: typeof json?.type === 'string' ? (json.type.split('/').pop() ?? null) : null,
      errors: Array.isArray(json?.errors)
        ? (json.errors as { pointer: string; code: string }[])
        : [],
    };
  } catch {
    return { ok: false, status: 0, problem: null, errors: [] };
  }
}

export const CART_EVENT = 'mg:cart';

async function cartCall(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<Result<Cart>> {
  const result = await call<Cart>(method, path, body);
  // Keeps the header count in step with every cart response.
  if (result.ok) {
    window.dispatchEvent(new CustomEvent<number>(CART_EVENT, { detail: result.data.itemCount }));
  }
  return result;
}

export const getCart = (locale: Locale) => cartCall('GET', `/api/v1/cart?locale=${locale}`);
export const addLine = (locale: Locale, body: CartLineCreateBody) =>
  cartCall('POST', `/api/v1/cart/lines?locale=${locale}`, body);
export const setQuantity = (locale: Locale, id: string, quantity: number) =>
  cartCall('PATCH', `/api/v1/cart/lines/${id}?locale=${locale}`, { quantity });
export const removeLine = (locale: Locale, id: string) =>
  cartCall('DELETE', `/api/v1/cart/lines/${id}?locale=${locale}`);

/** Message key (namespace `cart.issue`) of a line problem or a refused cart write. */
export function issueKey(code: string | undefined) {
  switch (code) {
    case 'out-of-stock':
      return 'outOfStock';
    case 'insufficient-stock':
      return 'insufficient';
    case 'quantity-over-limit':
      return 'overLimit';
    case 'unavailable':
      return 'unavailable';
    default:
      return 'generic';
  }
}

/** `issueKey`, or its number-less variant when the server gave no figure to quote. */
export function issueMessageKey(
  code: string | undefined,
  figures: { available?: number | undefined; max?: number | undefined } = {},
) {
  const key = issueKey(code);
  if (key === 'insufficient' && figures.available === undefined) return 'insufficientUnknown';
  if (key === 'overLimit' && figures.max === undefined) return 'overLimitUnknown';
  return key;
}
