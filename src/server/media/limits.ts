import 'server-only';

/** Non-blocking counting semaphore: callers that cannot get a slot are refused, never queued. */
export interface Semaphore {
  /** A release function, or null when every slot is taken. Release exactly once. */
  tryAcquire(): (() => void) | null;
}

export function createSemaphore(max: number): Semaphore {
  let active = 0;
  return {
    tryAcquire() {
      if (active >= max) return null;
      active += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active -= 1;
      };
    },
  };
}

/** In-memory fixed-window limiter (decision D5: per-process, `mem`). */
export interface UploadLimiter {
  /** Counts one attempt; returns seconds to wait when over the limit, else null. */
  hit(key: string, now: Date): number | null;
}

export function createUploadLimiter(limit: number, windowMs: number): UploadLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    hit(key, now) {
      const t = now.getTime();
      const start = Math.floor(t / windowMs) * windowMs;
      if (windows.size > 1000) {
        for (const [k, w] of windows) if (w.start < start) windows.delete(k);
      }
      const w = windows.get(key);
      if (!w || w.start !== start) {
        windows.set(key, { start, count: 1 });
        return null;
      }
      w.count += 1;
      return w.count > limit ? Math.max(1, Math.ceil((start + windowMs - t) / 1000)) : null;
    },
  };
}

/**
 * In-flight cap on open upload requests, counted from entry until the response (slow bodies
 * included): a process-wide maximum plus a per-key (staff) maximum. Refuses, never queues.
 */
export interface OpenUploadCap {
  /** A release function (call exactly once, in `finally`), or null when a cap is reached. */
  tryEnter(key: string): (() => void) | null;
}

export function createOpenUploadCap(maxTotal: number, maxPerKey: number): OpenUploadCap {
  let total = 0;
  const perKey = new Map<string, number>();
  return {
    tryEnter(key) {
      const mine = perKey.get(key) ?? 0;
      if (total >= maxTotal || mine >= maxPerKey) return null;
      total += 1;
      perKey.set(key, mine + 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        total -= 1;
        const left = (perKey.get(key) ?? 1) - 1;
        if (left <= 0) perKey.delete(key);
        else perKey.set(key, left);
      };
    },
  };
}

/** Process-wide defaults (decision D5). */
export const MAX_CONCURRENT_UPLOADS = 2;
export const UPLOADS_PER_MINUTE = 20;
export const MAX_OPEN_UPLOADS = 4;
export const MAX_OPEN_UPLOADS_PER_STAFF = 2;

interface UploadGuards {
  uploadSemaphore: Semaphore;
  uploadLimiter: UploadLimiter;
  openUploadCap: OpenUploadCap;
}

/**
 * Pinned on `globalThis` so module re-evaluation (dev HMR, duplicated bundles) cannot create a
 * second set of counters. The limits are per process: with several instances the effective
 * limits multiply by the instance count.
 */
const GUARDS_KEY = Symbol.for('maghara.media.uploadGuards');
const holder = globalThis as unknown as Record<symbol, UploadGuards | undefined>;
const guards: UploadGuards = (holder[GUARDS_KEY] ??= {
  uploadSemaphore: createSemaphore(MAX_CONCURRENT_UPLOADS),
  uploadLimiter: createUploadLimiter(UPLOADS_PER_MINUTE, 60_000),
  openUploadCap: createOpenUploadCap(MAX_OPEN_UPLOADS, MAX_OPEN_UPLOADS_PER_STAFF),
});

export const uploadSemaphore: Semaphore = guards.uploadSemaphore;
export const uploadLimiter: UploadLimiter = guards.uploadLimiter;
export const openUploadCap: OpenUploadCap = guards.openUploadCap;
