import { ROUTE_EVENT, type RouteEventDetail } from '@/components/layout/routeEvent';

/**
 * Hands App Router client navigations to the storefront cave curtain (MG-108, motion.md Revision 4 section 1).
 * Runs in the browser before hydration; it only dispatches a DOM event, so the router is never held or altered.
 * `replace` is ignored; `push` and `traverse` are forwarded. The listener lives in RouteCurtain.
 */
export function onRouterTransitionStart(
  url: string,
  navigationType: 'push' | 'replace' | 'traverse',
): void {
  try {
    if (navigationType === 'replace') return;
    const target = new URL(url, location.href);
    if (target.origin !== location.origin) return;
    const detail: RouteEventDetail = { type: navigationType, to: target.pathname };
    window.dispatchEvent(new CustomEvent<RouteEventDetail>(ROUTE_EVENT, { detail }));
  } catch {
    // Decoration only: never let it interfere with navigation.
  }
}
