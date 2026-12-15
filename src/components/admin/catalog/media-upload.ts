// Client pre-checks and error map for the product media upload (docs/design/admin-products.md 5.1).
// Limits come from the contract; the server stays the judge and every check has a server twin.
import { MEDIA_MAX_FILE_BYTES, MEDIA_MAX_PIXELS, MEDIA_MIN_WIDTH } from '@/contracts/media-admin';
import { failureKind, type AdminFailure } from '../admin-api';

export const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp';
export const ALT_MAX = 300;
const TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];

export type UploadErrorKey =
  | 'type'
  | 'tooLarge'
  | 'tooNarrow'
  | 'tooManyPixels'
  | 'altRequired'
  | 'altTooLong'
  | 'rate'
  | 'retry';

/** Type and size checks that need no decoding. */
export function checkFile(file: { type: string; size: number }): UploadErrorKey | null {
  if (!TYPES.includes(file.type)) return 'type';
  if (file.size > MEDIA_MAX_FILE_BYTES) return 'tooLarge';
  return null;
}

/** Dimension checks after the browser decoded the image. */
export function checkDimensions(width: number, height: number): UploadErrorKey | null {
  if (width < MEDIA_MIN_WIDTH) return 'tooNarrow';
  if (width * height > MEDIA_MAX_PIXELS) return 'tooManyPixels';
  return null;
}

export function checkAlt(az: string, en: string): { az?: UploadErrorKey; en?: UploadErrorKey } {
  const out: { az?: UploadErrorKey; en?: UploadErrorKey } = {};
  const a = az.trim();
  if (a === '') out.az = 'altRequired';
  else if ([...a].length > ALT_MAX) out.az = 'altTooLong';
  if ([...en.trim()].length > ALT_MAX) out.en = 'altTooLong';
  return out;
}

/** Message key for a failed upload; `seconds` is the wait of a 429. */
export function uploadErrorKey(failure: AdminFailure): { key: UploadErrorKey; seconds?: number } {
  if (failure.status === 413) return { key: 'tooLarge' };
  const kind = failureKind(failure);
  if (kind === 'rate') return { key: 'rate', seconds: failure.retryAfter ?? 30 };
  if (kind === 'validation') {
    const code = Object.values(failure.fields).join(' ');
    if (/size|large|bytes/i.test(code)) return { key: 'tooLarge' };
    if (/width|narrow/i.test(code)) return { key: 'tooNarrow' };
    if (/pixel/i.test(code)) return { key: 'tooManyPixels' };
    if (/alt/i.test(code)) return { key: 'altRequired' };
    return { key: 'type' };
  }
  return { key: 'retry' };
}

/** Seconds left of a rate-limit wait; never negative. */
export function secondsLeft(until: number, now: number): number {
  return Math.max(0, Math.ceil((until - now) / 1000));
}

export function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',');
}
