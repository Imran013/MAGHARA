// Pure helpers for the admin customer screens. No React, no I/O.
import {
  adminCustomerListQuery,
  CUSTOMER_STATUSES,
  type AdminCustomerStatus,
} from '@/contracts/admin-customers';

export const CUSTOMERS_PATH = '/api/v1/admin/customers';
export const PAGE_SIZE = 24;
export { CUSTOMER_STATUSES };

export interface CustomerFilters {
  q: string | null;
  status: AdminCustomerStatus | null;
}

export const EMPTY_FILTERS: CustomerFilters = { q: null, status: null };

/** URL -> filters. Malformed values are dropped so a hand-edited URL never causes a 422. */
export function parseCustomerFilters(params: { get(key: string): string | null }): CustomerFilters {
  const q = params.get('q')?.trim() ?? '';
  const status = params.get('status');
  return {
    q: q !== '' && adminCustomerListQuery.shape.q.safeParse(q).success ? q : null,
    status: CUSTOMER_STATUSES.find((value) => value === status) ?? null,
  };
}

export function hasFilters(filters: CustomerFilters): boolean {
  return filters.q !== null || filters.status !== null;
}

export function customersListPath(filters: CustomerFilters, cursor: string | null): string {
  const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (filters.q) query.set('q', filters.q);
  if (filters.status) query.set('status', filters.status);
  if (cursor) query.set('cursor', cursor);
  return `${CUSTOMERS_PATH}?${query.toString()}`;
}

export function filterUpdates(filters: CustomerFilters): Record<string, string | null> {
  return { q: filters.q, status: filters.status };
}

/** Length check on the trimmed text, as the server does. */
export function textError(
  value: string,
  min: number,
  max: number,
): 'required' | 'short' | 'long' | null {
  const length = value.trim().length;
  if (length === 0 && min > 0) return 'required';
  if (length < min) return 'short';
  if (length > max) return 'long';
  return null;
}

/** Which actions the state allows (the API checks again); permissions are applied by the caller. */
export function availableActions(status: AdminCustomerStatus): {
  disable: boolean;
  erasure: boolean;
} {
  return { disable: status === 'active', erasure: status !== 'anonymised' };
}
