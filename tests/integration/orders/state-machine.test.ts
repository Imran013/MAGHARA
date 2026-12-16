import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import {
  DELIVERY_PROGRESS_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  type DeliveryProgressStatus,
  type OrderStatus,
} from '@/contracts/orders';
import {
  assertDeliveryTransition,
  assertOrderTransition,
  assertPaymentTransition,
} from '@/server/orders';
import { createMigratedDb, sqlRows } from '../db/helpers';

/** Every allowed move, written from domain-model.md §4; every other pair must be refused. */
const ALLOWED = {
  order: [
    'pending_payment>confirmed',
    'pending_payment>expired',
    'pending_payment>cancelled',
    'confirmed>processing',
    'confirmed>cancelled',
    'processing>completed',
    'processing>cancelled',
    'expired>confirmed',
    'cancelled>confirmed',
  ],
  payment: [
    'initiated>pending',
    'initiated>paid',
    'initiated>failed',
    'initiated>cancelled',
    'initiated>expired',
    'initiated>failed_verification',
    'pending>paid',
    'pending>failed',
    'pending>cancelled',
    'pending>expired',
    'pending>failed_verification',
    'paid>partially_refunded',
    'paid>refunded',
    'partially_refunded>refunded',
    'failed_verification>paid',
    'failed_verification>failed',
    'expired>paid',
    'expired>failed_verification',
    'cancelled>paid',
    'cancelled>failed_verification',
    'failed>paid',
    'failed>failed_verification',
  ],
  delivery: [
    'not_started>preparing',
    'preparing>out_for_delivery',
    'preparing>ready_for_pickup',
    'out_for_delivery>delivered',
    'out_for_delivery>failed_attempt',
    'failed_attempt>out_for_delivery',
    'failed_attempt>returned',
    'ready_for_pickup>delivered',
  ],
};

const passes = (work: () => void) => {
  try {
    work();
    return true;
  } catch (error) {
    expect((error as { slug?: string }).slug).toBe('invalid-state-transition');
    return false;
  }
};

const allowed = <S extends string>(statuses: readonly S[], check: (from: S, to: S) => void) =>
  statuses
    .flatMap((from) =>
      statuses.filter((to) => passes(() => check(from, to))).map((to) => `${from}>${to}`),
    )
    .sort();

const LATE = { reviewReason: 'late_payment', paymentStatus: 'paid' } as const;

describe('order state machines (S5.5)', () => {
  it('allows exactly the documented order moves', () => {
    expect(allowed(ORDER_STATUSES, (f, t) => assertOrderTransition(f, t, LATE))).toEqual(
      [...ALLOWED.order].sort(),
    );
  });

  it('reinstates only a late, paid order (ADR-017)', () => {
    for (const from of ['expired', 'cancelled'] as OrderStatus[]) {
      for (const facts of [
        undefined,
        { reviewReason: null, paymentStatus: 'paid' },
        { reviewReason: 'duplicate_payment', paymentStatus: 'paid' },
        { reviewReason: 'late_payment', paymentStatus: 'expired' },
      ] as const) {
        expect(passes(() => assertOrderTransition(from, 'confirmed', facts))).toBe(false);
      }
    }
  });

  it('allows exactly the documented payment moves', () => {
    expect(allowed(PAYMENT_STATUSES, assertPaymentTransition)).toEqual([...ALLOWED.payment].sort());
  });

  it('allows exactly the documented delivery moves, by delivery type', () => {
    const run = (type: 'courier' | 'pickup') =>
      allowed(DELIVERY_PROGRESS_STATUSES, (f, t) =>
        assertDeliveryTransition(f, t, { type, status: 'processing' }),
      );
    expect(run('courier')).toEqual(
      ALLOWED.delivery.filter((m) => m !== 'preparing>ready_for_pickup').sort(),
    );
    expect(run('pickup')).toEqual(
      ALLOWED.delivery.filter((m) => !m.endsWith('>out_for_delivery')).sort(),
    );
  });

  it('allows delivery moves only for confirmed or processing orders', () => {
    const open = ORDER_STATUSES.filter((status) =>
      passes(() =>
        assertDeliveryTransition('not_started' as DeliveryProgressStatus, 'preparing', {
          type: 'courier',
          status,
        }),
      ),
    );
    expect(open).toEqual(['confirmed', 'processing']);
  });

  describe('database backstop', () => {
    let h: DbHandle;
    beforeAll(async () => {
      h = await createMigratedDb();
    });
    afterAll(async () => {
      await h.close();
    });

    it('seeds the same moves as the module', async () => {
      const rows = await sqlRows(
        h,
        'SELECT machine, from_status, to_status FROM status_transitions',
      );
      for (const machine of ['order', 'payment', 'delivery'] as const) {
        expect(
          rows
            .filter((r) => r.machine === machine)
            .map((r) => `${String(r.from_status)}>${String(r.to_status)}`)
            .sort(),
        ).toEqual([...ALLOWED[machine]].sort());
      }
    });
  });
});
