// Typed calls for the discovery flow admin API. Every write below a flow sends the flow version as
// `If-Match` and answers with the whole flow.
import type {
  DiscoveryFlowDto,
  DiscoveryFlowPatchBody,
  DiscoveryFlowSummaryDto,
  DiscoveryStepBody,
} from '@/contracts/discovery';
import { adminFetch } from '../admin-api';

export const FLOWS_PATH = '/api/v1/admin/discovery-flows';
export const flowPath = (id: string) => `${FLOWS_PATH}/${id}`;

export interface FlowsPage {
  items: DiscoveryFlowSummaryDto[];
}

export const createFlow = (name: string) =>
  adminFetch<DiscoveryFlowDto>('POST', FLOWS_PATH, { body: { name } });
export const patchFlow = (id: string, version: number, body: DiscoveryFlowPatchBody) =>
  adminFetch<DiscoveryFlowDto>('PATCH', flowPath(id), { body, ifMatch: version });
export const deleteFlow = (id: string, version: number) =>
  adminFetch<null>('DELETE', flowPath(id), { ifMatch: version });
// JSON-only routes answer 415 to a bodyless POST (LES-032).
export const activateFlow = (id: string, version: number) =>
  adminFetch<DiscoveryFlowDto>('POST', `${flowPath(id)}/activate`, { body: {}, ifMatch: version });
export const createStep = (id: string, version: number, body: DiscoveryStepBody) =>
  adminFetch<DiscoveryFlowDto>('POST', `${flowPath(id)}/steps`, { body, ifMatch: version });
export const replaceStep = (id: string, stepId: string, version: number, body: DiscoveryStepBody) =>
  adminFetch<DiscoveryFlowDto>('PUT', `${flowPath(id)}/steps/${stepId}`, {
    body,
    ifMatch: version,
  });
export const deleteStep = (id: string, stepId: string, version: number) =>
  adminFetch<DiscoveryFlowDto>('DELETE', `${flowPath(id)}/steps/${stepId}`, { ifMatch: version });
export const orderSteps = (id: string, version: number, ids: string[]) =>
  adminFetch<DiscoveryFlowDto>('PUT', `${flowPath(id)}/steps/order`, {
    body: { ids },
    ifMatch: version,
  });
