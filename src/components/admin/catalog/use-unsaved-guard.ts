'use client';
import { useCallback, useEffect, useState } from 'react';

/**
 * Guards a form with unsaved input. `requestClose` closes at once when clean, otherwise asks first
 * (`confirming` drives the "unsaved changes" dialog). While dirty the browser also warns on unload.
 */
export function useUnsavedGuard(dirty: boolean, close: () => void) {
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const requestClose = useCallback(() => {
    if (dirty) setConfirming(true);
    else close();
  }, [dirty, close]);

  const stay = useCallback(() => setConfirming(false), []);
  const discard = useCallback(() => {
    setConfirming(false);
    close();
  }, [close]);

  return { confirming, requestClose, stay, discard };
}
