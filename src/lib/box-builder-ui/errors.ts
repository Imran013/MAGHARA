import {
  BUILDER_ERROR_CODES,
  type BuilderError,
  type BuilderErrorCode,
} from '@/contracts/box-builder';

/** Where an error is shown: the packaging tiles, the item list, one row, the message field. */
export type ErrorLocation = 'packaging' | 'items' | 'row' | 'message';

export interface ErrorSpec {
  /** Step that owns the fix. */
  readonly step: 1 | 2 | 3;
  readonly location: ErrorLocation;
  /** Key under the `builder.errors` message namespace. */
  readonly key: string;
  /** Fix action offered next to the message. */
  readonly action: 'clear-packaging' | 'remove' | 'set-quantity' | 'change-box' | 'merge' | null;
}

/** Exhaustive over `BUILDER_ERROR_CODES` (unit-tested). */
export const ERROR_TABLE: Readonly<Record<BuilderErrorCode, ErrorSpec>> = {
  'packaging-unknown': {
    step: 1,
    location: 'packaging',
    key: 'packagingUnknown',
    action: 'clear-packaging',
  },
  'packaging-inactive': {
    step: 1,
    location: 'packaging',
    key: 'packagingInactive',
    action: 'clear-packaging',
  },
  'packaging-out-of-stock': {
    step: 1,
    location: 'packaging',
    key: 'packagingOutOfStock',
    action: 'clear-packaging',
  },
  'no-items': { step: 2, location: 'items', key: 'noItems', action: null },
  'unknown-variant': { step: 2, location: 'row', key: 'unknownVariant', action: 'remove' },
  unpublished: { step: 2, location: 'row', key: 'unpublished', action: 'remove' },
  'age-restricted': { step: 2, location: 'row', key: 'notAddable', action: 'remove' },
  'not-box-eligible': { step: 2, location: 'row', key: 'notAddable', action: 'remove' },
  'out-of-stock': { step: 2, location: 'row', key: 'outOfStock', action: 'remove' },
  'insufficient-stock': {
    step: 2,
    location: 'row',
    key: 'insufficientStock',
    action: 'set-quantity',
  },
  'quantity-out-of-range': { step: 2, location: 'row', key: 'quantityRange', action: null },
  'duplicate-variant': { step: 2, location: 'row', key: 'duplicate', action: 'merge' },
  'over-capacity': { step: 2, location: 'items', key: 'overCapacity', action: 'change-box' },
  'message-too-long': { step: 3, location: 'message', key: 'messageTooLong', action: null },
  'message-invalid-characters': {
    step: 3,
    location: 'message',
    key: 'messageInvalid',
    action: null,
  },
};

export interface MappedError {
  readonly error: BuilderError;
  readonly spec: ErrorSpec | null;
  /** Variant of the row the error belongs to (via the request index map). */
  readonly variantId: string | null;
  /** Message key under `builder.errors`; `generic` for unknown or future codes. */
  readonly key: string;
}

const KNOWN = new Set<string>(BUILDER_ERROR_CODES);
const ROW = /^\/items\/(\d+)(?:\/|$)/;

/** `requestVariants[i]` is the variant sent at index i; unknown codes fall back to the generic copy. */
export function mapErrors(
  errors: readonly BuilderError[],
  requestVariants: readonly string[],
): MappedError[] {
  return errors.map((error) => {
    const spec = KNOWN.has(error.code) ? ERROR_TABLE[error.code] : null;
    const m = ROW.exec(error.path);
    const variantId = m ? (requestVariants[Number(m[1])] ?? null) : null;
    return { error, spec, variantId, key: spec?.key ?? 'generic' };
  });
}

/** Lowest step with an error, so a failed Next can point at the cause. */
export function firstErrorStep(mapped: readonly MappedError[]): 1 | 2 | 3 | null {
  let best: 1 | 2 | 3 | null = null;
  for (const m of mapped) {
    const s = m.spec?.step ?? 2;
    if (best === null || s < best) best = s;
  }
  return best;
}
