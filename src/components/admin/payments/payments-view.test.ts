import { describe, expect, it } from 'vitest';
import type { AdminPaymentView } from '@/contracts/payments';
import {
  canRefundPayment,
  createRefundKeys,
  parsePaymentFilters,
  paymentsListPath,
  refundTotals,
} from './payments-view';

const money = (amountMinor: number) => ({ amountMinor, currency: 'AZN' as const });
const refund = (amountMinor: number, status: 'pending' | 'succeeded' | 'failed') => ({
  id: `${status}-${amountMinor}`,
  amount: money(amountMinor),
  reason: 'r',
  mode: 'provider' as const,
  status,
  staffUserId: 's',
  createdAt: '',
  completedAt: null,
});
const payment = (patch: Partial<AdminPaymentView>): AdminPaymentView => ({
  id: 'p',
  provider: 'sandbox',
  providerRef: 'ref',
  method: 'card',
  status: 'paid',
  isTest: true,
  amount: money(1000),
  refunded: money(0),
  initiatedAt: '',
  paidAt: null,
  events: [],
  refunds: [],
  ...patch,
});

describe('payment list filters', () => {
  it('drops malformed URL values', () => {
    const filters = parsePaymentFilters(
      new URLSearchParams('status=expired&reviewFlagged=yes&orderNumber=1'),
    );
    expect(paymentsListPath(filters, null)).toBe('/api/v1/admin/payments');
  });
  it('keeps valid values and the cursor', () => {
    const filters = parsePaymentFilters(
      new URLSearchParams('status=paid&reviewFlagged=false&orderNumber=MG-2026-000001'),
    );
    expect(paymentsListPath(filters, 'c')).toBe(
      '/api/v1/admin/payments?status=paid&reviewFlagged=false&orderNumber=MG-2026-000001&cursor=c',
    );
  });
});

describe('refund totals', () => {
  it('keeps pending refunds apart from confirmed ones', () => {
    const p = payment({
      status: 'partially_refunded',
      refunded: money(500),
      refunds: [refund(200, 'succeeded'), refund(300, 'pending'), refund(900, 'failed')],
    });
    expect(refundTotals(p)).toEqual({ confirmed: 200, pending: 300, remaining: 500 });
    expect(canRefundPayment(p)).toBe(true);
  });
  it('offers no refund without remaining money or a capture', () => {
    expect(canRefundPayment(payment({ refunded: money(1000) }))).toBe(false);
    expect(canRefundPayment(payment({ status: 'failed' }))).toBe(false);
  });
});

describe('createRefundKeys', () => {
  const body = { amountMinor: 100, reason: 'r' };

  it('reuses a key only until the submit is answered', () => {
    const keys = createRefundKeys();
    const first = keys.request(payment({}), body).key;
    expect(keys.request(payment({}), body).key).toBe(first);
    keys.answered('p', body);
    expect(keys.request(payment({}), body).key).not.toBe(first);
  });

  it('drops an unanswered key once its refund is on screen at the next dialog', () => {
    const keys = createRefundKeys();
    const old = refund(100, 'succeeded');
    const first = keys.request(payment({ refunds: [old] }), body).key;
    // A refund that was there before the submit is not the answer to it.
    keys.dialogOpened(payment({ refunds: [old] }));
    expect(keys.request(payment({}), body).key).toBe(first);
    keys.dialogOpened(payment({ refunds: [old, refund(100, 'pending')] }));
    expect(keys.request(payment({}), body).key).not.toBe(first);
  });
});
