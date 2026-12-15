import { describe, expect, it } from 'vitest';
import { MEDIA_MAX_FILE_BYTES, MEDIA_MAX_PIXELS, MEDIA_MIN_WIDTH } from '@/contracts/media-admin';
import type { AdminFailure } from '../admin-api';
import {
  checkAlt,
  checkDimensions,
  checkFile,
  formatMb,
  secondsLeft,
  uploadErrorKey,
} from './media-upload';

const fail = (over: Partial<AdminFailure>): AdminFailure => ({
  ok: false,
  status: 500,
  slug: 'internal',
  fields: {},
  ...over,
});

describe('client pre-checks', () => {
  it('follows the contract constants', () => {
    expect(checkFile({ type: 'image/png', size: MEDIA_MAX_FILE_BYTES })).toBeNull();
    expect(checkFile({ type: 'image/png', size: MEDIA_MAX_FILE_BYTES + 1 })).toBe('tooLarge');
    expect(checkFile({ type: 'image/gif', size: 10 })).toBe('type');
    expect(checkDimensions(MEDIA_MIN_WIDTH, 100)).toBeNull();
    expect(checkDimensions(MEDIA_MIN_WIDTH - 1, 100)).toBe('tooNarrow');
    expect(checkDimensions(MEDIA_MAX_PIXELS / 1000, 1001)).toBe('tooManyPixels');
  });
  it('validates alt text', () => {
    expect(checkAlt('  ', '')).toEqual({ az: 'altRequired' });
    expect(checkAlt('a'.repeat(301), '')).toEqual({ az: 'altTooLong' });
    expect(checkAlt('ok', 'b'.repeat(301))).toEqual({ en: 'altTooLong' });
    expect(checkAlt('ok', '')).toEqual({});
  });
});

describe('error map', () => {
  it('maps 429 with Retry-After', () => {
    expect(uploadErrorKey(fail({ status: 429, slug: 'rate-limited', retryAfter: 12 }))).toEqual({
      key: 'rate',
      seconds: 12,
    });
  });
  it('maps size, validation and network', () => {
    expect(uploadErrorKey(fail({ status: 413 })).key).toBe('tooLarge');
    expect(uploadErrorKey(fail({ status: 422, slug: 'validation' })).key).toBe('type');
    expect(uploadErrorKey(fail({ status: 0, slug: 'network' })).key).toBe('retry');
    expect(uploadErrorKey(fail({ status: 503 })).key).toBe('retry');
  });
  it('counts down without going negative', () => {
    expect(secondsLeft(10_000, 7_500)).toBe(3);
    expect(secondsLeft(10_000, 12_000)).toBe(0);
    expect(formatMb(5 * 1024 * 1024)).toBe('5,0');
  });
});
