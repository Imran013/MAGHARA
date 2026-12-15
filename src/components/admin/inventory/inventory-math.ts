// Pure helpers for the stock adjustment dialog (docs/design/admin-products.md 6.2). The server stays
// the judge; every check here has a server twin.
import { MAX_ADJUSTMENT, type AdjustBody } from '@/contracts/inventory-admin';
import { failureKind, type AdminFailure } from '../admin-api';

export const REASON_MIN = 3;
export const REASON_MAX = 300;

export type DeltaError = 'deltaRequired' | 'deltaZero' | 'deltaRange' | 'belowReserved';
export type ReasonError = 'reasonLength';

export interface AdjustErrors {
  delta?: DeltaError;
  reason?: ReasonError;
}

/** Whole number from text such as "20", "-5" or "+3"; null when it is not one. */
export function parseDelta(text: string): number | null {
  const value = text.trim();
  if (!/^[+-]?\d{1,9}$/.test(value)) return null;
  return Number(value);
}

export function previewOnHand(onHand: number, delta: number): number {
  return onHand + delta;
}

export function previewAvailable(onHand: number, reserved: number, delta: number): number {
  return onHand + delta - reserved;
}

/** True when the new on-hand count would fall under the reserved quantity. */
export function belowReserved(onHand: number, reserved: number, delta: number): boolean {
  return onHand + delta < reserved;
}

function controlCharacter(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function reasonValid(reason: string): boolean {
  return reason.length >= REASON_MIN && reason.length <= REASON_MAX && !controlCharacter(reason);
}

export function validateAdjust(
  item: { onHand: number; reserved: number },
  input: { delta: string; reason: string },
): AdjustErrors {
  const errors: AdjustErrors = {};
  const raw = input.delta.trim();
  const delta = parseDelta(raw);
  if (raw === '') errors.delta = 'deltaRequired';
  else if (delta === null) errors.delta = 'deltaRange';
  else if (delta === 0) errors.delta = 'deltaZero';
  else if (Math.abs(delta) > MAX_ADJUSTMENT) errors.delta = 'deltaRange';
  else if (belowReserved(item.onHand, item.reserved, delta)) errors.delta = 'belowReserved';
  if (!reasonValid(input.reason.trim())) errors.reason = 'reasonLength';
  return errors;
}

/** Request body from valid text input; null while the input has format errors. */
export function adjustBody(input: { delta: string; reason: string }): AdjustBody | null {
  const delta = parseDelta(input.delta);
  if (delta === null || delta === 0 || Math.abs(delta) > MAX_ADJUSTMENT) return null;
  const reason = input.reason.trim();
  return reasonValid(reason) ? { delta, reason } : null;
}

/** Server answer -> field error (409 conflict means below-reserved and lands on delta). */
export function serverAdjustErrors(failure: AdminFailure): AdjustErrors {
  const out: AdjustErrors = {};
  const kind = failureKind(failure);
  if (kind === 'restricted' && failure.slug === 'conflict') out.delta = 'belowReserved';
  if (kind === 'validation') {
    const code = failure.fields.delta;
    if (code !== undefined) out.delta = code === 'zero_delta' ? 'deltaZero' : 'deltaRange';
    if (failure.fields.reason !== undefined) out.reason = 'reasonLength';
  }
  return out;
}

export interface KeySlot {
  key: string;
  signature: string;
}

/**
 * One `Idempotency-Key` per dialog session: the same body reuses the key (double click, retry after a
 * network error); a changed delta or reason mints a new one.
 */
export function keyFor(slot: KeySlot | null, body: AdjustBody, mint: () => string): KeySlot {
  const signature = JSON.stringify([body.delta, body.reason]);
  return slot !== null && slot.signature === signature ? slot : { key: mint(), signature };
}
