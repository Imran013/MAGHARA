'use client';
import { useCallback, useEffect, useState } from 'react';
import { adminFetch, type AdminResult } from './admin-api';

interface Slot<T> {
  path: string;
  version: number;
  result: AdminResult<T>;
}

/**
 * GET a list or detail endpoint. `path` null means "do not load". Returns `result` null while
 * loading; `reload` refetches the same path (used for retry and after successful actions).
 */
export function useAdminQuery<T>(path: string | null) {
  const [version, setVersion] = useState(0);
  const [slot, setSlot] = useState<Slot<T> | null>(null);

  useEffect(() => {
    if (path === null) return;
    let active = true;
    void adminFetch<T>('GET', path).then((result) => {
      if (active) setSlot({ path, version, result });
    });
    return () => {
      active = false;
    };
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // A reload keeps the previous rows on screen until the new response arrives (no flash, focus stays).
  const showing = slot !== null && path !== null && slot.path === path;
  return { result: showing ? slot.result : null, reload };
}
