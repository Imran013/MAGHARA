import 'server-only';
import { AppError } from '@/server/shared';

export interface MemoryLimiter {
  /** Counts one request; throws 429 with `Retry-After` once `limit` is passed in the window. */
  hit(key: string, now: Date): void;
}

/**
 * Fixed-window in-process counter (api-contracts section 3, store `mem`: per instance, resets on
 * restart; acceptable for a stateless, side-effect-free endpoint). Memory is bounded: expired
 * windows are dropped, and past `maxKeys` the oldest entries go first.
 */
export function createMemoryLimiter(
  limit: number,
  windowMs: number,
  maxKeys = 10_000,
): MemoryLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    hit(key, now) {
      const t = now.getTime();
      const start = Math.floor(t / windowMs) * windowMs;
      if (windows.size >= maxKeys && !windows.has(key)) {
        for (const [k, w] of windows) if (w.start < start) windows.delete(k);
        while (windows.size >= maxKeys) {
          const oldest = windows.keys().next().value;
          if (oldest === undefined) break;
          windows.delete(oldest);
        }
      }
      const w = windows.get(key);
      if (!w || w.start !== start) {
        windows.set(key, { start, count: 1 });
        return;
      }
      w.count += 1;
      if (w.count > limit) {
        throw new AppError('rate-limited', 'Too many requests. Try again shortly.', undefined, {
          retryAfterSeconds: Math.max(1, Math.ceil((start + windowMs - t) / 1000)),
        });
      }
    },
  };
}
