// Pure helpers for the admin list pages: URL state, cursor trail, audit diff. No React, no I/O.

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Keys whose values are never shown in the audit drawer, whatever the server returned. */
const SENSITIVE_KEY = /password|secret|token|hash|totp|recovery|cookie|session|key/i;
export const MASKED = '[gizlədilib]';

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** Cursor trail kept in the URL (`trail=c1,c2`): the cursors of the pages before the current one. */
export function parseTrail(raw: string | null): string[] {
  return raw ? raw.split(',').filter((part) => part.length > 0) : [];
}

/** Next page: the current cursor (if any) joins the trail. */
export function trailForNext(trail: readonly string[], cursor: string | null): string[] {
  return cursor === null ? [...trail] : [...trail, cursor];
}

/** Previous page: the last trail entry is the cursor (null means the first page). */
export function stepBack(trail: readonly string[]): { cursor: string | null; trail: string[] } {
  const rest = trail.slice(0, -1);
  return { cursor: trail.length === 0 ? null : (trail[trail.length - 1] ?? null), trail: rest };
}

/** Returns a `?query` string with `updates` applied; `null` or empty values remove the key. */
export function buildSearch(
  current: URLSearchParams,
  updates: Record<string, string | null | undefined>,
): string {
  const next = new URLSearchParams(current.toString());
  for (const [key, value] of Object.entries(updates)) {
    if (value === null || value === undefined || value === '') next.delete(key);
    else next.set(key, value);
  }
  const text = next.toString();
  return text.length > 0 ? `?${text}` : '';
}

/** Search text as the API accepts it: control and format characters removed, trimmed, at most 100 characters. */
export function cleanSearch(raw: string): string {
  return Array.from(raw.replace(/[\p{Cc}\p{Cf}]/gu, ''))
    .slice(0, 100)
    .join('')
    .trim();
}

/** `datetime-local` value (local wall time) -> ISO instant, or undefined when empty or invalid. */
export function localToIso(value: string): string | undefined {
  if (value.trim() === '') return undefined;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

export function isRangeInverted(from: string, to: string): boolean {
  const a = localToIso(from);
  const b = localToIso(to);
  return a !== undefined && b !== undefined && a >= b;
}

export interface DiffRow {
  field: string;
  before: string;
  after: string;
  changed: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function show(key: string, value: unknown): string {
  if (SENSITIVE_KEY.test(key)) return MASKED;
  if (value === undefined) return '—';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

/**
 * Field-by-field diff of two audit snapshots. Objects are compared key by key; any other shape is a
 * single `value` row. Sensitive keys are masked on both sides.
 */
export function auditDiff(before: unknown, after: unknown): DiffRow[] {
  const a = asRecord(before);
  const b = asRecord(after);
  if (a === null && b === null) {
    if (before === undefined && after === undefined) return [];
    const same = JSON.stringify(before) === JSON.stringify(after);
    return [
      {
        field: 'value',
        before: show('value', before),
        after: show('value', after),
        changed: !same,
      },
    ];
  }
  const keys = [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].sort();
  return keys.map((key) => {
    const left = a?.[key];
    const right = b?.[key];
    return {
      field: key,
      before: show(key, left),
      after: show(key, right),
      changed: JSON.stringify(left) !== JSON.stringify(right),
    };
  });
}

/** Metadata as display rows, masked the same way as the diff. */
export function metadataRows(metadata: unknown): { key: string; value: string }[] {
  const record = asRecord(metadata);
  if (record === null)
    return metadata === null || metadata === undefined
      ? []
      : [{ key: 'value', value: show('value', metadata) }];
  return Object.keys(record)
    .sort()
    .map((key) => ({ key, value: show(key, record[key]) }));
}
