import { describe, expect, it } from 'vitest';
import { hasPermission } from './access';

describe('hasPermission', () => {
  it('allows items that need no permission', () => {
    expect(hasPermission([], undefined)).toBe(true);
  });

  it('requires the exact permission code', () => {
    expect(hasPermission(['orders.read'], 'orders.read')).toBe(true);
    expect(hasPermission(['orders.read'], 'orders.write')).toBe(false);
    expect(hasPermission([], 'orders.read')).toBe(false);
  });
});
