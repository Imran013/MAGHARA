import { describe, expect, it } from 'vitest';
import type { AdminOrderDetailView } from '@/contracts/orders';
import {
  availableActions,
  filterUpdates,
  hasFilters,
  ordersListPath,
  parseOrderFilters,
  textError,
} from './orders-view';

const params = (query: string) => new URLSearchParams(query);

describe('parseOrderFilters', () => {
  it('keeps valid values and drops malformed ones', () => {
    const f = parseOrderFilters(
      params('status=confirmed&payment=nope&from=2026-12-01&to=bad&customer=a&review=open'),
    );
    expect(f.status).toBe('confirmed');
    expect(f.payment).toBeNull();
    expect(f.from).toBe('2026-12-01');
    expect(f.to).toBeNull();
    expect(f.customer).toBeNull();
    expect(f.review).toBe(true);
  });

  it('drops an inverted range', () => {
    const f = parseOrderFilters(params('from=2026-12-10&to=2026-12-01'));
    expect(f.from).toBeNull();
    expect(f.to).toBeNull();
  });
});

describe('ordersListPath', () => {
  it('encodes filters and cursor', () => {
    const f = parseOrderFilters(params('status=processing&review=open&customer=Əli'));
    const path = ordersListPath(f, 'abc');
    expect(path).toContain('status=processing');
    expect(path).toContain('review=open');
    expect(path).toContain('cursor=abc');
    expect(hasFilters(f)).toBe(true);
    expect(filterUpdates(f).review).toBe('open');
  });
});

describe('availableActions', () => {
  const base = {
    status: 'confirmed',
    paymentStatus: 'paid',
    review: null,
  } as unknown as AdminOrderDetailView;
  it('follows the state machine', () => {
    expect(availableActions(base).transition).toBe('processing');
    expect(availableActions({ ...base, status: 'processing' }).transition).toBe('completed');
    expect(availableActions({ ...base, status: 'completed' })).toMatchObject({
      transition: null,
      cancel: false,
    });
  });
  it('offers reinstate only for a late payment on a closed order', () => {
    const late = {
      ...base,
      status: 'cancelled',
      review: { reason: 'late_payment', resolved: false },
    } as AdminOrderDetailView;
    expect(availableActions(late)).toMatchObject({ reinstate: true, resolve: true });
    expect(availableActions({ ...late, paymentStatus: 'failed' }).reinstate).toBe(false);
    expect(
      availableActions({ ...late, review: { reason: 'late_payment', resolved: true } }),
    ).toMatchObject({ reinstate: false, resolve: false });
  });
});

describe('textError', () => {
  it('checks the trimmed length', () => {
    expect(textError('  ', 3, 300)).toBe('required');
    expect(textError(' ab ', 3, 300)).toBe('short');
    expect(textError('abc', 3, 300)).toBeNull();
    expect(textError('x'.repeat(301), 3, 300)).toBe('long');
    expect(textError('', 0, 300)).toBeNull();
  });
});
