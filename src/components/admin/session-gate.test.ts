import { describe, expect, it } from 'vitest';
import { isSignedOutError } from './session-gate';

describe('isSignedOutError', () => {
  it('treats missing and partial sessions as signed out', () => {
    expect(isSignedOutError({ slug: 'unauthenticated' })).toBe(true);
    expect(isSignedOutError({ slug: 'two-factor-required' })).toBe(true);
  });

  it('does not treat infrastructure or permission failures as signed out', () => {
    expect(isSignedOutError(new Error('connection refused'))).toBe(false);
    expect(isSignedOutError({ slug: 'forbidden' })).toBe(false);
    expect(isSignedOutError({ slug: 'unavailable' })).toBe(false);
    expect(isSignedOutError(undefined)).toBe(false);
  });
});
