import { describe, expect, it } from 'vitest';
import { formatDate, formatDateShort, formatDateTime, formatDateTimeShort } from './time';

const INVALID = new Date('not a date');

describe('formatDateShort', () => {
  it('formats dd.MM.yyyy in Asia/Baku', () => {
    expect(formatDateShort(new Date('2026-12-12T10:30:00Z'))).toBe('12.12.2026');
  });

  it('zero-pads single-digit day and month', () => {
    expect(formatDateShort(new Date('2026-03-05T10:00:00Z'))).toBe('05.03.2026');
  });

  it('rolls to the next Baku day from 20:00 UTC', () => {
    expect(formatDateShort(new Date('2026-12-12T19:59:00Z'))).toBe('12.12.2026');
    expect(formatDateShort(new Date('2026-12-12T20:00:00Z'))).toBe('13.12.2026');
    expect(formatDateShort(new Date('2026-12-12T23:59:00Z'))).toBe('13.12.2026');
  });

  it('rolls over month and year boundaries in Baku time', () => {
    expect(formatDateShort(new Date('2026-12-31T20:00:00Z'))).toBe('01.01.2027');
  });

  it('rejects an invalid Date the same way formatDate does', () => {
    expect(() => formatDate(INVALID)).toThrow(RangeError);
    expect(() => formatDateShort(INVALID)).toThrow(RangeError);
  });
});

describe('formatDateTime', () => {
  const d = new Date('2026-12-12T10:30:00Z');

  it('formats az (default) and en with 24h Baku time', () => {
    expect(formatDateTime(d)).toBe('12 dekabr 2026, 14:30');
    expect(formatDateTime(d, 'az')).toBe('12 dekabr 2026, 14:30');
    expect(formatDateTime(d, 'en')).toBe('12 December 2026, 14:30');
  });

  it('shows midnight as 00:00 on the rolled-over day', () => {
    expect(formatDateTime(new Date('2026-12-12T20:00:00Z'), 'az')).toBe('13 dekabr 2026, 00:00');
  });

  it('keeps the late-evening Baku time before rollover', () => {
    expect(formatDateTime(new Date('2026-12-12T19:59:00Z'), 'en')).toBe('12 December 2026, 23:59');
  });

  it('rejects an invalid Date', () => {
    expect(() => formatDateTime(INVALID)).toThrow(RangeError);
  });
});

describe('formatDateTimeShort', () => {
  it('formats dd.MM.yyyy HH:mm', () => {
    expect(formatDateTimeShort(new Date('2026-12-12T10:30:00Z'))).toBe('12.12.2026 14:30');
  });

  it('zero-pads day, month, hour and minute', () => {
    expect(formatDateTimeShort(new Date('2026-03-05T00:05:00Z'))).toBe('05.03.2026 04:05');
  });

  it('rolls to next day at 20:00 UTC with 00:00 time', () => {
    expect(formatDateTimeShort(new Date('2026-12-12T20:00:00Z'))).toBe('13.12.2026 00:00');
    expect(formatDateTimeShort(new Date('2026-12-12T23:59:00Z'))).toBe('13.12.2026 03:59');
  });

  it('rejects an invalid Date', () => {
    expect(() => formatDateTimeShort(INVALID)).toThrow(RangeError);
  });
});
