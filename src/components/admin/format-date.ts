/**
 * Locale-stable numeric date-time for admin tables: `11.12.2026 15:02:59` (24h, staff's local zone).
 * The `az` ICU data has no usable month names, so only numeric parts are used and ordered by hand.
 */
const formatter = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function formatDateTime(value: string | number | Date, withSeconds = true): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const p: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) p[part.type] = part.value;
  const time = `${p.hour}:${p.minute}${withSeconds ? `:${p.second}` : ''}`;
  return `${p.day}.${p.month}.${p.year} ${time}`;
}
