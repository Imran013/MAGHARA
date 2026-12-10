import { describe, expect, it } from 'vitest';
import {
  auditDiff,
  buildSearch,
  cleanSearch,
  isRangeInverted,
  isUuid,
  localToIso,
  MASKED,
  metadataRows,
  parseTrail,
  stepBack,
  trailForNext,
} from './admin-query';

describe('cursor trail', () => {
  it('parses, extends and steps back through the trail', () => {
    expect(parseTrail(null)).toEqual([]);
    expect(parseTrail('a,b')).toEqual(['a', 'b']);
    expect(trailForNext([], null)).toEqual([]);
    expect(trailForNext(['a'], 'b')).toEqual(['a', 'b']);
    expect(stepBack(['a', 'b'])).toEqual({ cursor: 'b', trail: ['a'] });
    expect(stepBack(['a'])).toEqual({ cursor: 'a', trail: [] });
    expect(stepBack([])).toEqual({ cursor: null, trail: [] });
  });
});

describe('buildSearch', () => {
  it('sets, replaces and removes keys without touching the others', () => {
    const current = new URLSearchParams('status=active&cursor=x');
    expect(buildSearch(current, { cursor: null, role: 'r1' })).toBe('?status=active&role=r1');
    expect(buildSearch(current, { status: '' })).toBe('?cursor=x');
    expect(buildSearch(new URLSearchParams(), {})).toBe('');
  });
});

describe('dates and ids', () => {
  it('converts local date-time values and detects inverted ranges', () => {
    expect(localToIso('')).toBeUndefined();
    expect(localToIso('not a date')).toBeUndefined();
    expect(localToIso('2026-12-10T10:00')).toBe(new Date('2026-12-10T10:00').toISOString());
    expect(isRangeInverted('2026-12-10T10:00', '2026-12-09T10:00')).toBe(true);
    expect(isRangeInverted('2026-12-09T10:00', '2026-12-10T10:00')).toBe(false);
    expect(isRangeInverted('', '2026-12-10T10:00')).toBe(false);
  });

  it('accepts only UUID-shaped ids', () => {
    expect(isUuid('0195c0a4-7b1e-7c3a-9d2f-1a2b3c4d5e6f')).toBe(true);
    expect(isUuid('not-an-id')).toBe(false);
  });
});

describe('auditDiff', () => {
  it('marks only the fields that changed and sorts by field name', () => {
    const rows = auditDiff(
      { status: 'active', fullName: 'A' },
      { status: 'disabled', fullName: 'A' },
    );
    expect(rows).toEqual([
      { field: 'fullName', before: 'A', after: 'A', changed: false },
      { field: 'status', before: 'active', after: 'disabled', changed: true },
    ]);
  });

  it('masks sensitive fields on both sides', () => {
    const [row] = auditDiff({ totpSecret: 'abc' }, { totpSecret: 'xyz' });
    expect(row).toEqual({ field: 'totpSecret', before: MASKED, after: MASKED, changed: true });
  });

  it('handles missing snapshots and scalar values', () => {
    expect(auditDiff(undefined, undefined)).toEqual([]);
    expect(auditDiff(null, { a: 1 })).toEqual([
      { field: 'a', before: '—', after: '1', changed: true },
    ]);
    expect(auditDiff(1, 1)).toEqual([{ field: 'value', before: '1', after: '1', changed: false }]);
  });
});

describe('metadataRows', () => {
  it('lists metadata keys with masked sensitive values', () => {
    expect(metadataRows({ reason: 'x', passwordHash: 'h' })).toEqual([
      { key: 'passwordHash', value: MASKED },
      { key: 'reason', value: 'x' },
    ]);
    expect(metadataRows(null)).toEqual([]);
  });
});

describe('cleanSearch', () => {
  it('trims, strips control and format characters and bounds the length', () => {
    expect(cleanSearch('  Əli\u0007 \u202e ')).toBe('Əli');
    expect(cleanSearch('a'.repeat(150))).toHaveLength(100);
    expect(cleanSearch('   ')).toBe('');
  });
});
