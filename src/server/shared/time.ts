import 'server-only';
import { DEFAULT_LOCALE, type Locale } from '@/contracts/locales';
export const BAKU_TZ = 'Asia/Baku';

/** Injectable clock for modules and tests. */
export type Clock = () => Date;
export const systemClock: Clock = () => new Date();

const MONTHS = [
  'yanvar',
  'fevral',
  'mart',
  'aprel',
  'may',
  'iyun',
  'iyul',
  'avqust',
  'sentyabr',
  'oktyabr',
  'noyabr',
  'dekabr',
] as const;

const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: BAKU_TZ,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export interface BakuParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export function bakuParts(date: Date): BakuParts {
  const out: Record<string, number> = {};
  for (const p of parts.formatToParts(date)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return {
    year: out['year'] ?? 0,
    month: out['month'] ?? 0,
    day: out['day'] ?? 0,
    hour: out['hour'] ?? 0,
    minute: out['minute'] ?? 0,
  };
}

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** `12 dekabr 2026` (az) / `12 December 2026` (en), Asia/Baku. */
export function formatDate(date: Date, locale: Locale = DEFAULT_LOCALE): string {
  const p = bakuParts(date);
  const months = locale === 'en' ? MONTHS_EN : MONTHS;
  return `${p.day} ${months[p.month - 1] ?? ''} ${p.year}`;
}

/** `14:30`, 24h (Asia/Baku); same for every locale. */
export function formatTime(date: Date, locale: Locale = DEFAULT_LOCALE): string {
  void locale;
  return formatTimeAz(date);
}

/** `12 dekabr 2026` (Asia/Baku). */
export function formatDateAz(date: Date): string {
  return formatDate(date, 'az');
}

/** `14:30`, 24h (Asia/Baku). */
export function formatTimeAz(date: Date): string {
  const p = bakuParts(date);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** `12.12.2026` (dd.MM.yyyy, Asia/Baku). */
export function formatDateShort(date: Date): string {
  const p = bakuParts(date);
  return `${pad2(p.day)}.${pad2(p.month)}.${p.year}`;
}

/** `12 dekabr 2026, 14:30` (az) / `12 December 2026, 14:30` (en), 24h Asia/Baku. */
export function formatDateTime(date: Date, locale: Locale = DEFAULT_LOCALE): string {
  return `${formatDate(date, locale)}, ${formatTimeAz(date)}`;
}

/** `12.12.2026 14:30` (dd.MM.yyyy HH:mm, Asia/Baku); admin surfaces. */
export function formatDateTimeShort(date: Date): string {
  return `${formatDateShort(date)} ${formatTimeAz(date)}`;
}

/** UTC instant of 00:00 Asia/Baku on the Baku calendar day containing `date`. */
export function startOfBakuDay(date: Date): Date {
  const p = bakuParts(date);
  // Offset at that local midnight, derived from the zone rather than hardcoded.
  const guess = Date.UTC(p.year, p.month - 1, p.day);
  const local = bakuParts(new Date(guess));
  const offsetMs =
    Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute) - guess;
  return new Date(guess - offsetMs);
}
