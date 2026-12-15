import {
  MAX_BOX_SLOTS,
  MAX_GIFT_MESSAGE,
  type BuilderError,
  type BuilderValidation,
} from '@/contracts/box-builder';

/** What the database says about a packaging option; `null` when the id does not exist. */
export interface PackagingFacts {
  readonly priceMinor: number;
  readonly capacitySlots: number;
  readonly active: boolean;
  readonly builderVisible: boolean;
  readonly available: number;
}

/** What the database says about a variant; `null` when the id does not exist. */
export interface VariantFacts {
  readonly priceMinor: number;
  readonly variantActive: boolean;
  readonly published: boolean;
  readonly salesEnabled: boolean;
  /** A standard product flagged `box_eligible`. */
  readonly boxEligible: boolean;
  readonly available: number;
}

export interface LineFacts {
  readonly variantId: string;
  readonly quantity: number;
  readonly variant: VariantFacts | null;
}

const NO_CONTROL = /[\p{Cc}\p{Cf}]/u;

/** NFC, LF line ends, trimmed: the form a message is measured and later stored in. */
export const normalizeMessage = (raw: string): string =>
  raw.normalize('NFC').replace(/\r\n?/g, '\n').trim();

/**
 * Business rules of a custom box, over already-loaded facts (no I/O). Prices are integer qepik
 * from `facts` only. Lines whose quantity is outside 1..MAX_BOX_SLOTS or whose variant is unknown
 * are left out of the price and of the capacity count; they carry their own error instead.
 */
export function evaluateBox(
  packaging: PackagingFacts | null,
  lines: readonly LineFacts[],
  giftMessage: string | undefined,
): BuilderValidation {
  const errors: BuilderError[] = [];

  if (!packaging) errors.push({ path: '/packagingId', code: 'packaging-unknown' });
  else if (!packaging.active || !packaging.builderVisible) {
    errors.push({ path: '/packagingId', code: 'packaging-inactive' });
  } else if (packaging.available < 1) {
    errors.push({ path: '/packagingId', code: 'packaging-out-of-stock', available: 0 });
  }

  if (lines.length === 0) errors.push({ path: '/items', code: 'no-items' });

  const seen = new Set<string>();
  let used = 0;
  let itemsTotal = 0;
  lines.forEach((line, i) => {
    const at = `/items/${i}`;
    const duplicate = seen.has(line.variantId);
    seen.add(line.variantId);
    if (duplicate) errors.push({ path: `${at}/variantId`, code: 'duplicate-variant' });

    const inRange =
      Number.isInteger(line.quantity) && line.quantity >= 1 && line.quantity <= MAX_BOX_SLOTS;
    if (!inRange) {
      errors.push({
        path: `${at}/quantity`,
        code: 'quantity-out-of-range',
        min: 1,
        max: MAX_BOX_SLOTS,
      });
    }

    const v = line.variant;
    if (!v) {
      errors.push({ path: `${at}/variantId`, code: 'unknown-variant' });
      return;
    }
    if (inRange) {
      used += line.quantity;
      itemsTotal += v.priceMinor * line.quantity;
    }
    if (!v.published || !v.variantActive) {
      errors.push({ path: `${at}/variantId`, code: 'unpublished' });
      return;
    }
    if (!v.salesEnabled) {
      errors.push({ path: `${at}/variantId`, code: 'age-restricted' });
      return;
    }
    if (!v.boxEligible) errors.push({ path: `${at}/variantId`, code: 'not-box-eligible' });
    if (v.available < 1) {
      errors.push({ path: `${at}/quantity`, code: 'out-of-stock', available: 0 });
    } else if (inRange && v.available < line.quantity) {
      errors.push({
        path: `${at}/quantity`,
        code: 'insufficient-stock',
        available: v.available,
      });
    }
  });

  if (packaging && used > packaging.capacitySlots) {
    errors.push({
      path: '/items',
      code: 'over-capacity',
      capacity: packaging.capacitySlots,
      used,
    });
  }

  if (giftMessage !== undefined) {
    const message = normalizeMessage(giftMessage);
    if ([...message].length > MAX_GIFT_MESSAGE) {
      errors.push({ path: '/giftMessage', code: 'message-too-long', limit: MAX_GIFT_MESSAGE });
    } else if (NO_CONTROL.test(message.replace(/\n/g, ''))) {
      errors.push({ path: '/giftMessage', code: 'message-invalid-characters' });
    }
  }

  const packagingMinor = packaging?.priceMinor ?? 0;
  return {
    valid: errors.length === 0,
    priceMinor: {
      packaging: packagingMinor,
      items: itemsTotal,
      total: packagingMinor + itemsTotal,
    },
    errors,
  };
}
