// Movement `type` is an open string in the contract: known values get a label, anything else is shown
// raw so nothing is hidden (docs/design/admin-products.md 6.3).
const KNOWN = {
  adjustment: 'typeAdjustment',
  reserve: 'typeReserve',
  release: 'typeRelease',
  sale: 'typeSale',
  return: 'typeReturn',
  receipt: 'typeReceipt',
} as const;

export type MovementTypeKey = (typeof KNOWN)[keyof typeof KNOWN];

/** Message key for a known type, null for an unknown one (show the raw value). */
export function movementTypeKey(type: string): MovementTypeKey | null {
  return Object.hasOwn(KNOWN, type) ? KNOWN[type as keyof typeof KNOWN] : null;
}

/** "+20" / "-5" / "0"; the sign is always in the text. */
export function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}
