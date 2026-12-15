import { describe, expect, it } from 'vitest';
import { inventoryListPath, movementsPath } from '../inventory/inventory-api';
import { uploadFailure } from './media-api';

describe('uploadFailure', () => {
  it('reads slug, field codes and Retry-After from a problem response', () => {
    const body = JSON.stringify({
      type: 'https://x.test/problems/rate-limited',
      errors: [{ pointer: '/altAz', code: 'too_long' }],
    });
    expect(uploadFailure(429, body, '30')).toEqual({
      ok: false,
      status: 429,
      slug: 'rate-limited',
      fields: { altAz: 'too_long' },
      retryAfter: 30,
    });
  });

  it('survives a non-JSON body and ignores a bad Retry-After', () => {
    expect(uploadFailure(502, '<html>', 'soon')).toEqual({
      ok: false,
      status: 502,
      slug: 'internal',
      fields: {},
    });
  });
});

describe('inventory paths', () => {
  it('builds the list path with only the active parameters', () => {
    expect(inventoryListPath({})).toBe('/api/v1/admin/inventory');
    expect(inventoryListPath({ q: 'SKU-1', lowStock: true, cursor: 'c' })).toBe(
      '/api/v1/admin/inventory?q=SKU-1&lowStock=true&cursor=c',
    );
  });

  it('builds the movements path', () => {
    expect(movementsPath('i1')).toBe('/api/v1/admin/inventory/i1/movements');
    expect(movementsPath('i1', 'a b')).toBe('/api/v1/admin/inventory/i1/movements?cursor=a+b');
  });
});
