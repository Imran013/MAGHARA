'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ROUTE_EVENT, type RouteEventDetail } from './routeEvent';
import styles from './RouteCurtain.module.css';

/** The head title is updated by Next just after the commit; read it once that has settled. */
const TITLE_DELAY_MS = 120;

/**
 * Page-transition rule (motion.md "Page transitions"): after a client route change commits, scroll to top
 * (push only; traverse keeps the browser's restored scroll), move focus to the page `<h1>` (or `<main>`), and
 * announce the new title in an always-mounted polite live region. Independent of the cave curtain animation.
 */
export function RouteAnnouncer() {
  const pathname = usePathname();
  const prevRef = useRef(pathname);
  const kindRef = useRef<RouteEventDetail['type']>('push');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const onRoute = (event: Event) => {
      kindRef.current = (event as CustomEvent<RouteEventDetail>).detail.type;
    };
    window.addEventListener(ROUTE_EVENT, onRoute);
    return () => window.removeEventListener(ROUTE_EVENT, onRoute);
  }, []);

  useEffect(() => {
    if (prevRef.current === pathname) return;
    prevRef.current = pathname;
    const kind = kindRef.current;
    kindRef.current = 'push';

    if (kind === 'push') window.scrollTo(0, 0);
    const target =
      document.querySelector<HTMLElement>('main h1') ??
      document.querySelector<HTMLElement>('h1') ??
      document.querySelector<HTMLElement>('main');
    if (target) {
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }
    setMessage('');
    const timer = setTimeout(() => {
      setMessage(document.title || target?.textContent?.trim() || '');
    }, TITLE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [pathname]);

  return (
    <div role="status" aria-live="polite" className={styles.status} data-route-announcer>
      {message}
    </div>
  );
}
