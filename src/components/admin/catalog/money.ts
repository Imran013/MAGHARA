// Money in the admin UI: whole qepik on the wire (`money_minor`, 0 .. 10^12), manat with two decimals
// on screen ("12,50 AZN"). Pure string math, never floats, so 0.1 + 0.2 style drift cannot occur.

export const MONEY_MAX_MINOR = 1_000_000_000_000;

export type ParseReason = 'empty' | 'format' | 'decimals' | 'range';
export type ParsedMoney = { ok: true; minor: number } | { ok: false; reason: ParseReason };

/**
 * Manat text ("12", "12,5", "12.50") -> integer qepik. Rejects negatives, more than two decimals,
 * exponents, grouping and anything above 10^12 qepik.
 */
export function parseManat(input: string): ParsedMoney {
  const text = input.trim();
  if (text === '') return { ok: false, reason: 'empty' };
  const match = /^(\d+)(?:[.,](\d*))?$/.exec(text);
  if (match === null) return { ok: false, reason: 'format' };
  const whole = (match[1] as string).replace(/^0+(?=\d)/, '');
  const fraction = match[2] ?? '';
  if (fraction.length > 2) return { ok: false, reason: 'decimals' };
  // More than 11 digits already exceed 10^12 qepik; stop before precision is lost.
  if (whole.length > 11) return { ok: false, reason: 'range' };
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (minor > MONEY_MAX_MINOR) return { ok: false, reason: 'range' };
  return { ok: true, minor };
}

/** Qepik -> input text with decimal comma and no grouping ("1250" -> "12,50"). */
export function minorToInput(minor: number): string {
  const whole = Math.trunc(minor / 100);
  const cents = String(minor % 100).padStart(2, '0');
  return `${whole},${cents}`;
}

/** Qepik -> display text with grouping by non-breaking space and the currency ("12,50 AZN"). */
export function formatMinor(minor: number): string {
  const [whole = '0', cents = '00'] = minorToInput(minor).split(',');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped},${cents} AZN`;
}

/** Price range for a list row: one value when equal, "from - to" otherwise, "-" when unknown. */
export function formatPriceRange(from: number | null, to: number | null): string {
  if (from === null && to === null) return '-';
  if (from === null || to === null || from === to) return formatMinor((from ?? to) as number);
  return `${formatMinor(from)} - ${formatMinor(to)}`;
}
