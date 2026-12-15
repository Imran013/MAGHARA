'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const subscribe = () => () => {};

/**
 * Renders dialogs under `document.body` so their `<form>`s are never nested in the editor's form
 * (nested forms submit natively and reload the page). React still bubbles synthetic submit events
 * through portals, so the wrapper stops them from reaching the editor's own `onSubmit`.
 */
export function Detached({ children }: { children: ReactNode }) {
  const client = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  if (!client) return null;
  return createPortal(
    <div onSubmit={(e) => e.stopPropagation()}>{children}</div>,
    document.body,
  );
}
