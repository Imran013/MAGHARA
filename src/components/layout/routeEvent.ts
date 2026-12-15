/** Contract between `src/instrumentation-client.ts` (dispatcher) and `RouteCurtain` (listener). */
export const ROUTE_EVENT = 'mg:route';

export type RouteEventDetail = { type: 'push' | 'traverse'; to: string };
