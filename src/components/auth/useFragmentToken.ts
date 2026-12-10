'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { takeFragmentToken } from './fragment';

export interface FragmentRead {
  /** A well-formed token, or null when the fragment was absent or malformed. */
  token: string | null;
  /** The URL carried any fragment at all (a malformed one means a broken link). */
  hadFragment: boolean;
}

// The fragment can only be read once (it is removed from the URL), so the first read is kept in
// memory for this page. Keyed by path so a later page in the same session starts fresh.
let read: (FragmentRead & { path: string }) | undefined;

export function snapshot(): FragmentRead {
  const path = window.location.pathname;
  if (read === undefined || read.path !== path) {
    const hadFragment = window.location.hash !== '';
    read = { token: takeFragmentToken(), hadFragment, path };
  }
  return read;
}

let consumers = 0;

/** Counts a mounted consumer; the cache is dropped once none is left (the deferred check keeps Strict Mode's remount safe). */
export function trackConsumer(): () => void {
  consumers += 1;
  return () => {
    consumers -= 1;
    setTimeout(() => {
      if (consumers === 0) read = undefined;
    }, 0);
  };
}

const subscribe = () => () => undefined;

/** `null` on the server and during hydration; the one-time read afterwards. */
export function useFragmentToken(): FragmentRead | null {
  useEffect(trackConsumer, []);
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
