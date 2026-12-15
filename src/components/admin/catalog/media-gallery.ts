// Gallery state helpers: order staging, remove/restore and per-id fetch states
// (docs/design/admin-products.md 5.2). The staged order lives in the product draft (`media`).
import type { MediaDto } from '@/contracts/media-admin';
import { moveItem } from './catalog-codes';
import { getMedia } from './media-api';

export const MEDIA_LIMIT = 30;
export const FETCH_CONCURRENCY = 6;

export type MediaState =
  { state: 'loading' } | { state: 'error' } | { state: 'ready'; media: MediaDto };

export const atLimit = (count: number) => count >= MEDIA_LIMIT;

/** New order after moving `id` one place; same array when the move is impossible. */
export function moveMedia(
  ids: readonly string[],
  id: string,
  dir: 'up' | 'down',
): readonly string[] {
  return moveItem(ids, ids.indexOf(id), dir === 'up' ? -1 : 1);
}

/** Removes an id (the asset is not deleted); `restoreMedia` puts it back where it was. */
export function removeMedia(ids: readonly string[], id: string): { ids: string[]; at: number } {
  return { ids: ids.filter((x) => x !== id), at: ids.indexOf(id) };
}

export function restoreMedia(ids: readonly string[], id: string, at: number): string[] {
  if (ids.includes(id) || ids.length >= MEDIA_LIMIT) return [...ids];
  const next = [...ids];
  next.splice(Math.min(Math.max(at, 0), next.length), 0, id);
  return next;
}

/** Appends an uploaded asset; refused at the limit or when already present. */
export function appendMedia(ids: readonly string[], id: string): string[] {
  return ids.includes(id) || atLimit(ids.length) ? [...ids] : [...ids, id];
}

/** Runs `worker` over `items` with at most `limit` in flight. */
export async function runLimited<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const item = items[next++] as T;
      await worker(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

/** Loads `GET /admin/media/{id}` per id (concurrency 6); each result is reported as it arrives. */
export function loadMedia(
  ids: readonly string[],
  onState: (id: string, state: MediaState) => void,
): Promise<void> {
  return runLimited(ids, FETCH_CONCURRENCY, async (id) => {
    const result = await getMedia(id);
    onState(id, result.ok ? { state: 'ready', media: result.data } : { state: 'error' });
  });
}
