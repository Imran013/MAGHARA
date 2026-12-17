import { describe, expect, it } from 'vitest';
import {
  availableActions,
  customersListPath,
  hasFilters,
  parseCustomerFilters,
} from './customers-view';

const params = (query: string) => new URLSearchParams(query);

describe('customers view', () => {
  it('drops malformed filters', () => {
    expect(parseCustomerFilters(params('q=a&status=bogus'))).toEqual({ q: null, status: null });
    expect(parseCustomerFilters(params('q=%20Əli%20&status=disabled'))).toEqual({
      q: 'Əli',
      status: 'disabled',
    });
  });
  it('builds the list path', () => {
    expect(customersListPath({ q: 'ab', status: 'active' }, 'c1')).toBe(
      '/api/v1/admin/customers?limit=24&q=ab&status=active&cursor=c1',
    );
    expect(hasFilters({ q: null, status: null })).toBe(false);
  });
  it('limits actions by status', () => {
    expect(availableActions('active')).toEqual({ disable: true, erasure: true });
    expect(availableActions('disabled')).toEqual({ disable: false, erasure: true });
    expect(availableActions('anonymised')).toEqual({ disable: false, erasure: false });
  });
});
