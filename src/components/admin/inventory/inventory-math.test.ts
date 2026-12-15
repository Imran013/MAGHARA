import { describe, expect, it } from 'vitest';
import type { AdminFailure } from '../admin-api';
import {
  adjustBody,
  belowReserved,
  keyFor,
  parseDelta,
  previewAvailable,
  previewOnHand,
  serverAdjustErrors,
  validateAdjust,
} from './inventory-math';
import { movementTypeKey, signed } from './movement-types';

const item = { onHand: 10, reserved: 4 };
const fail = (status: number, slug: string, fields: Record<string, string> = {}): AdminFailure => ({
  ok: false,
  status,
  slug,
  fields,
});

describe('preview math', () => {
  it('computes new on-hand and available', () => {
    expect(previewOnHand(10, 20)).toBe(30);
    expect(previewAvailable(10, 4, -5)).toBe(1);
  });
  it('flags a drop below reserved only when strictly below', () => {
    expect(belowReserved(10, 4, -6)).toBe(false);
    expect(belowReserved(10, 4, -7)).toBe(true);
  });
});

describe('parseDelta', () => {
  it('accepts signed whole numbers', () => {
    expect(parseDelta(' 20 ')).toBe(20);
    expect(parseDelta('-5')).toBe(-5);
    expect(parseDelta('+3')).toBe(3);
  });
  it('rejects decimals and text', () => {
    expect(parseDelta('1.5')).toBeNull();
    expect(parseDelta('abc')).toBeNull();
    expect(parseDelta('')).toBeNull();
  });
});

describe('validateAdjust', () => {
  const ok = { delta: '5', reason: 'Yeni partiya' };
  it('passes valid input', () => {
    expect(validateAdjust(item, ok)).toEqual({});
    expect(adjustBody(ok)).toEqual({ delta: 5, reason: 'Yeni partiya' });
  });
  it('rejects zero, empty, over-limit and fractional deltas', () => {
    expect(validateAdjust(item, { ...ok, delta: '0' }).delta).toBe('deltaZero');
    expect(validateAdjust(item, { ...ok, delta: '' }).delta).toBe('deltaRequired');
    expect(validateAdjust(item, { ...ok, delta: '100001' }).delta).toBe('deltaRange');
    expect(validateAdjust(item, { ...ok, delta: '1.5' }).delta).toBe('deltaRange');
    expect(adjustBody({ ...ok, delta: '100001' })).toBeNull();
    expect(adjustBody({ ...ok, delta: '0' })).toBeNull();
  });
  it('accepts exactly the limit', () => {
    expect(validateAdjust(item, { ...ok, delta: '100000' })).toEqual({});
  });
  it('blocks below-reserved and bad reasons', () => {
    expect(validateAdjust(item, { ...ok, delta: '-7' }).delta).toBe('belowReserved');
    expect(validateAdjust(item, { ...ok, reason: 'ab' }).reason).toBe('reasonLength');
    expect(validateAdjust(item, { ...ok, reason: 'a'.repeat(301) }).reason).toBe('reasonLength');
    expect(validateAdjust(item, { ...ok, reason: 'abc\u0007' }).reason).toBe('reasonLength');
  });
});

describe('serverAdjustErrors', () => {
  it('maps 409 conflict to below-reserved on delta', () => {
    expect(serverAdjustErrors(fail(409, 'conflict'))).toEqual({ delta: 'belowReserved' });
  });
  it('maps 422 field codes', () => {
    expect(serverAdjustErrors(fail(422, 'validation', { delta: 'zero_delta' })).delta).toBe(
      'deltaZero',
    );
    expect(serverAdjustErrors(fail(422, 'validation', { reason: 'too_short' })).reason).toBe(
      'reasonLength',
    );
  });
  it('leaves other failures for the summary', () => {
    expect(serverAdjustErrors(fail(404, 'not-found'))).toEqual({});
    expect(serverAdjustErrors(fail(0, 'network'))).toEqual({});
  });
});

describe('idempotency key', () => {
  let n = 0;
  const mint = () => `key-${++n}`;
  const body = { delta: 5, reason: 'Sayım fərqi' };
  it('reuses the key for the same body (retry, double click)', () => {
    const first = keyFor(null, body, mint);
    const again = keyFor(first, { ...body }, mint);
    expect(again.key).toBe(first.key);
  });
  it('mints a new key when delta or reason changes', () => {
    const first = keyFor(null, body, mint);
    expect(keyFor(first, { ...body, delta: 6 }, mint).key).not.toBe(first.key);
    expect(keyFor(first, { ...body, reason: 'Başqa səbəb' }, mint).key).not.toBe(first.key);
  });
});

describe('movement types', () => {
  it('labels known types', () => {
    expect(movementTypeKey('adjustment')).toBe('typeAdjustment');
    expect(movementTypeKey('receipt')).toBe('typeReceipt');
  });
  it('falls back to null for unknown or prototype names', () => {
    expect(movementTypeKey('mystery')).toBeNull();
    expect(movementTypeKey('toString')).toBeNull();
  });
  it('writes the sign in text', () => {
    expect(signed(20)).toBe('+20');
    expect(signed(-5)).toBe('-5');
    expect(signed(0)).toBe('0');
  });
});
