import { describe, expect, it } from 'vitest';
import {
  MEDIA_LIMIT,
  appendMedia,
  atLimit,
  moveMedia,
  removeMedia,
  restoreMedia,
  runLimited,
} from './media-gallery';

describe('gallery order', () => {
  it('moves one place and ignores edges', () => {
    expect(moveMedia(['a', 'b', 'c'], 'b', 'up')).toEqual(['b', 'a', 'c']);
    expect(moveMedia(['a', 'b', 'c'], 'c', 'down')).toEqual(['a', 'b', 'c']);
    expect(moveMedia(['a', 'b'], 'a', 'up')).toEqual(['a', 'b']);
  });
  it('removes and restores at the old position', () => {
    const { ids, at } = removeMedia(['a', 'b', 'c'], 'b');
    expect(ids).toEqual(['a', 'c']);
    expect(restoreMedia(ids, 'b', at)).toEqual(['a', 'b', 'c']);
  });
  it('enforces the 30 limit and no duplicates', () => {
    const full = Array.from({ length: MEDIA_LIMIT }, (_, i) => `m${i}`);
    expect(atLimit(full.length)).toBe(true);
    expect(appendMedia(full, 'x')).toEqual(full);
    expect(appendMedia(['a'], 'a')).toEqual(['a']);
    expect(appendMedia(['a'], 'b')).toEqual(['a', 'b']);
    expect(restoreMedia(full, 'x', 0)).toEqual(full);
  });
});

describe('runLimited', () => {
  it('never exceeds the concurrency limit', async () => {
    let active = 0;
    let peak = 0;
    await runLimited(
      Array.from({ length: 20 }, (_, i) => i),
      6,
      async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 1));
        active--;
      },
    );
    expect(peak).toBe(6);
  });
});
