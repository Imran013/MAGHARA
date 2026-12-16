'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BuilderValidation, ValidateBody } from '@/contracts/box-builder';
import { validateBox } from './api';
import type { Draft } from './draft';

export const VALIDATE_DEBOUNCE_MS = 400;

export interface ValidationState {
  /** `idle`: nothing to validate (no packaging); `failed`: network, 5xx or 429. */
  readonly phase: 'idle' | 'loading' | 'ready' | 'failed';
  /** Latest applied response; kept (dimmed) while a newer request runs. */
  readonly result: BuilderValidation | null;
  /** Variant sent at each request index, for mapping `/items/{i}` errors. */
  readonly variants: readonly string[];
  /** The request body this result answers; equals `key` when the result is current. */
  readonly answered: string | null;
}

const IDLE: ValidationState = { phase: 'idle', result: null, variants: [], answered: null };

export function bodyOf(
  d: Pick<Draft, 'packagingId' | 'items' | 'giftMessage'>,
): ValidateBody | null {
  if (!d.packagingId) return null;
  return {
    packagingId: d.packagingId,
    items: d.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
    ...(d.giftMessage !== '' ? { giftMessage: d.giftMessage } : {}),
  };
}

const NOTHING = { result: null, variants: [], answered: null, failed: null };
type Applied = Omit<ValidationState, 'phase'> & { readonly failed: string | null };

/**
 * Debounced `POST /box-builder/validate`. Only the latest response is applied (request id guard);
 * `refresh()` re-runs immediately (step change, Next, retry).
 */
export function useValidation(draft: Draft, enabled: boolean) {
  const [applied, setApplied] = useState<Applied>(NOTHING);
  const [nonce, setNonce] = useState(0);
  const immediate = useRef(false);
  const latest = useRef(0);
  const body = bodyOf(draft);
  const key = body ? JSON.stringify(body) : null;
  /** One request attempt: a retry of the same body is a new token. */
  const token = `${nonce}:${key}`;

  useEffect(() => {
    const id = ++latest.current;
    if (key === null || !enabled) return;
    const sent = JSON.parse(key) as ValidateBody;
    const ctrl = new AbortController();
    const delay = immediate.current ? 0 : VALIDATE_DEBOUNCE_MS;
    immediate.current = false;
    const timer = setTimeout(() => {
      validateBox(sent, ctrl.signal).then(
        (result) => {
          if (id !== latest.current) return;
          const variants = sent.items.map((i) => i.variantId);
          setApplied({ result, variants, answered: key, failed: null });
        },
        () => {
          if (ctrl.signal.aborted || id !== latest.current) return;
          setApplied((s) => ({ ...s, failed: token }));
        },
      );
    }, delay);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key, token, enabled]);

  const refresh = useCallback(() => {
    immediate.current = true;
    setNonce((n) => n + 1);
  }, []);

  let state: ValidationState = IDLE;
  if (!enabled) {
    // Offline: keep the price that answers this very draft; nothing is requested.
    if (key !== null && applied.answered === key) {
      const { result, variants, answered } = applied;
      state = { result, variants, answered, phase: 'ready' };
    }
  } else if (key !== null) {
    const { failed, ...rest } = applied;
    const phase = failed === token ? 'failed' : applied.answered === key ? 'ready' : 'loading';
    state = { ...rest, phase };
  }
  /** The applied result answers exactly the current draft. */
  const current = state.phase === 'ready';
  return { state, current, refresh };
}
