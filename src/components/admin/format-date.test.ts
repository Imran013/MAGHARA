import { describe, expect, it } from 'vitest';
import { formatDateTime } from './format-date';

describe('formatDateTime', () => {
  it('renders dd.mm.yyyy hh:mm:ss without month names', () => {
    expect(formatDateTime(new Date(2026, 11, 11, 15, 2, 59))).toBe('11.12.2026 15:02:59');
  });
  it('can drop seconds and uses 24h midnight', () => {
    expect(formatDateTime(new Date(2026, 0, 5, 0, 7, 9), false)).toBe('05.01.2026 00:07');
  });
  it('returns an empty string for invalid input', () => {
    expect(formatDateTime('nope')).toBe('');
  });
});
