'use client';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { RouteAnnouncer } from './RouteAnnouncer';
import { ROUTE_EVENT, type RouteEventDetail } from './routeEvent';
import { Wordmark } from './Wordmark';
import styles from './RouteCurtain.module.css';

/** Time the old page stays covered at least, measured from the moment closing began (--mg-duration-base). */
const MIN_COVER_MS = 220;
/** If nothing has committed this long after closing began, open anyway and show the slow-page signal. */
const CAP_MS = 1200;
/** The slow-page signal is dropped after this long even if the page never commits. */
const SLOW_CLEAR_MS = 10_000;
/** Fallback for a missing transitionend (route-out is 280ms). */
const OPEN_FALLBACK_MS = 600;

type Phase = 'idle' | 'closing' | 'opening';

function curtainEnabled(): boolean {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  if (matchMedia('(forced-colors: active)').matches) return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !conn?.saveData;
}

/**
 * Storefront route transition (motion.md Revision 4 section 1): a rock slab with a gable edge rises, covers the
 * page and sinks again once the new pathname has committed. It never delays or alters navigation: state is kept
 * in a data-state attribute and moves with CSS transitions. Fed by `src/instrumentation-client.ts`.
 */
export function RouteCurtain() {
  const t = useTranslations('common');
  const pathname = usePathname();
  const rootRef = useRef<HTMLDivElement>(null);
  const slabRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef(pathname);
  const commitRef = useRef<(path: string) => void>(() => undefined);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    const slab = slabRef.current;
    if (!root || !slab) return;

    let phase: Phase = 'idle';
    let pending: { from: string } | null = null;
    let startedAt = 0;
    let openedAt = 0;
    let capTimer: ReturnType<typeof setTimeout> | undefined;
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let finishTimer: ReturnType<typeof setTimeout> | undefined;
    let slowTimer: ReturnType<typeof setTimeout> | undefined;

    const setPhase = (next: Phase) => {
      phase = next;
      root.dataset['state'] = next;
    };
    const hideSlow = () => {
      clearTimeout(slowTimer);
      setSlow(false);
    };
    const finish = () => {
      clearTimeout(finishTimer);
      if (phase === 'opening') setPhase('idle');
    };
    const open = () => {
      clearTimeout(openTimer);
      if (phase !== 'closing') return;
      setPhase('opening');
      openedAt = performance.now();
      finishTimer = setTimeout(finish, OPEN_FALLBACK_MS);
    };
    const onCap = () => {
      if (phase === 'closing') open();
      if (pending) {
        setSlow(true);
        slowTimer = setTimeout(hideSlow, SLOW_CLEAR_MS);
      }
    };
    const reset = () => {
      clearTimeout(capTimer);
      clearTimeout(openTimer);
      clearTimeout(finishTimer);
      pending = null;
      hideSlow();
      setPhase('idle');
    };

    const onPush = (to: string) => {
      if (to === location.pathname) {
        // Back to the page already shown: nothing to wait for.
        if (pending) {
          pending = null;
          clearTimeout(capTimer);
          hideSlow();
          open();
        }
        return;
      }
      pending = { from: pathRef.current };
      if (phase === 'closing') {
        // Keep the curtain; neither restart it nor extend the cap.
        clearTimeout(openTimer);
        return;
      }
      hideSlow();
      clearTimeout(capTimer);
      clearTimeout(finishTimer);
      startedAt = performance.now();
      capTimer = setTimeout(onCap, CAP_MS);
      if (curtainEnabled()) setPhase('closing');
    };

    const onRoute = (event: Event) => {
      const detail = (event as CustomEvent<RouteEventDetail>).detail;
      if (detail.type === 'traverse') reset();
      else onPush(detail.to);
    };
    const onKey = (event: KeyboardEvent) => {
      // Focus must never be left behind a covering overlay (WCAG 2.4.11); navigation carries on.
      if (event.key === 'Tab' || event.key === 'Escape') open();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) reset();
    };
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target !== slab || event.propertyName !== 'transform') return;
      // Ignore the tail of a closing transition that ended just as opening was requested.
      if (performance.now() - openedAt > 100) finish();
    };

    commitRef.current = (path) => {
      if (!pending || path === pending.from) return;
      pending = null;
      clearTimeout(capTimer);
      hideSlow();
      if (phase === 'closing') {
        openTimer = setTimeout(open, Math.max(0, MIN_COVER_MS - (performance.now() - startedAt)));
      }
    };

    window.addEventListener(ROUTE_EVENT, onRoute);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pageshow', onPageShow);
    slab.addEventListener('transitionend', onTransitionEnd);
    return () => {
      window.removeEventListener(ROUTE_EVENT, onRoute);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pageshow', onPageShow);
      slab.removeEventListener('transitionend', onTransitionEnd);
      commitRef.current = () => undefined;
      reset();
    };
  }, []);

  useEffect(() => {
    pathRef.current = pathname;
    commitRef.current(pathname);
  }, [pathname]);

  return (
    <>
      <div ref={rootRef} className={styles.root} data-state="idle" aria-hidden="true">
        <div className={styles.echo} />
        <div ref={slabRef} className={styles.slab} />
        <div className={styles.art}>
          <svg
            className={styles.model}
            viewBox="-48 -120 496 620"
            aria-hidden="true"
            focusable="false"
          >
            <g fill="none" strokeWidth="1.5">
              <path
                vectorEffect="non-scaling-stroke"
                stroke="var(--mg-stone-500)"
                d="M-16 500V251.6L200 -40L416 251.6V500"
              />
              <path
                vectorEffect="non-scaling-stroke"
                stroke="var(--mg-cave-600)"
                d="M-32 500V233.2L200 -80L432 233.2V500"
              />
              <path
                vectorEffect="non-scaling-stroke"
                stroke="var(--mg-cave-700)"
                d="M-48 500V214.8L200 -120L448 214.8V500"
              />
            </g>
            <path fill="var(--mg-void-1000)" d="M0 500V270L200 0L400 270V500Z" />
            <path fill="var(--mg-ember-400)" d="M130 500L200 360L270 500Z" />
          </svg>
          <div className={styles.name}>
            <Wordmark />
          </div>
        </div>
      </div>
      {slow ? <div className={styles.slow} aria-hidden="true" /> : null}
      <div role="status" className={styles.status}>
        {slow ? t('pageLoading') : ''}
      </div>
      <RouteAnnouncer />
    </>
  );
}
