import { describe, expect, it } from 'vitest';
import { uuidv7 } from './ids';
import { formatDateAz, formatTimeAz, startOfBakuDay } from './time';

describe('uuidv7', () => {
  it('has version 7, RFC variant and sorts by time', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });
});

describe('Asia/Baku time', () => {
  it('formats date and time in Baku (UTC+4)', () => {
    const d = new Date('2026-12-12T10:30:00Z');
    expect(formatDateAz(d)).toBe('12 dekabr 2026');
    expect(formatTimeAz(d)).toBe('14:30');
  });

  it('rolls the Baku day over at 20:00 UTC', () => {
    expect(startOfBakuDay(new Date('2026-12-12T19:59:00Z')).toISOString()).toBe(
      '2026-12-11T20:00:00.000Z',
    );
    expect(startOfBakuDay(new Date('2026-12-12T20:00:00Z')).toISOString()).toBe(
      '2026-12-12T20:00:00.000Z',
    );
  });
});

describe('locale-aware date helpers', () => {
  const d = new Date('2026-12-12T10:30:00Z');
  it('formats dates per locale in Asia/Baku', async () => {
    const { formatDate, formatTime, formatDateAz } = await import('./time');
    expect(formatDate(d)).toBe('12 dekabr 2026');
    expect(formatDate(d, 'az')).toBe(formatDateAz(d));
    expect(formatDate(d, 'en')).toBe('12 December 2026');
    expect(formatTime(d, 'en')).toBe('14:30');
  });
});
