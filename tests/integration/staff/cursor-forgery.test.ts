import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { signCursor, verifyCursor } from '@/server/shared';

const flip = (c: string): string => (c === 'A' ? 'B' : 'A');

/** Replace the character at `index` with a guaranteed-different one. */
const mutateAt = (text: string, index: number): string =>
  `${text.slice(0, index)}${flip(text.charAt(index))}${text.slice(index + 1)}`;

describe('cursor forgery is deterministic', () => {
  it('rejects a changed signature char, a changed payload char and a non-canonical MAC encoding on every fresh key', () => {
    for (let i = 0; i < 200; i++) {
      const key = randomBytes(32);
      const cursor = signCursor(key, 'staff:list', [`2026-12-01T10:00:0${i % 10}Z`, `id-${i}`]);
      expect(verifyCursor(key, 'staff:list', cursor)).not.toBeNull();
      const dot = cursor.indexOf('.');
      // Middle of the MAC: all 6 bits significant.
      expect(verifyCursor(key, 'staff:list', mutateAt(cursor, dot + 10))).toBeNull();
      // Payload part.
      expect(verifyCursor(key, 'staff:list', mutateAt(cursor, 2))).toBeNull();
      // Last MAC char carries only 4 significant bits: every spelling with the same decoded
      // bytes but a different text must be rejected (strict canonical form).
      const last = cursor.charAt(cursor.length - 1);
      for (const alt of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_') {
        if (alt === last) continue;
        expect(verifyCursor(key, 'staff:list', `${cursor.slice(0, -1)}${alt}`)).toBeNull();
      }
    }
  });
});
