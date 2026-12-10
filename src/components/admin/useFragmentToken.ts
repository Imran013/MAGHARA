'use client';
import { useEffect, useRef, useState } from 'react';
import { scrubFragment, tokenFromFragment } from './staff-auth-flow';

export interface FragmentToken {
  /** False until the fragment has been read on the client (never true on the server). */
  ready: boolean;
  token: string | null;
}

/**
 * Takes the one-time token from the URL fragment, then removes the fragment from the address bar.
 * The token lives only in this component's state: no module cache, no storage, no query string.
 * The ref keeps the read to the first effect run, so React strict mode cannot erase the token by
 * reading the already-scrubbed address on its second run.
 */
export function useFragmentToken(): FragmentToken {
  const [state, setState] = useState<FragmentToken>({ ready: false, token: null });
  const consumed = useRef(false);

  useEffect(() => {
    if (consumed.current) return;
    consumed.current = true;
    const token = tokenFromFragment(window.location.hash);
    scrubFragment();
    setState({ ready: true, token });
  }, []);

  return state;
}
