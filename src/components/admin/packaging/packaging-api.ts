// Typed calls for the packaging admin API (`/api/v1/admin/packaging`). Writes carry `If-Match`
// (the row `version`); the caller wraps them in `useStepUp()` like every other catalog write.
import type {
  PackagingCreateBody,
  PackagingDto,
  PackagingPatchBody,
  PackagingStatus,
} from '@/lib/packaging/contract';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminResult } from '../admin-api';

export const PACKAGING_PATH = '/api/v1/admin/packaging';

export type PackagingPage = Page<PackagingDto>;

export function packagingListPath(q: string, status: PackagingStatus | null): string {
  const search = new URLSearchParams();
  if (q !== '') search.set('q', q);
  if (status !== null) search.set('status', status);
  const text = search.toString();
  return text === '' ? PACKAGING_PATH : `${PACKAGING_PATH}?${text}`;
}

export function getPackaging(id: string): Promise<AdminResult<PackagingDto>> {
  return adminFetch<PackagingDto>('GET', `${PACKAGING_PATH}/${id}`);
}

export function createPackaging(body: PackagingCreateBody): Promise<AdminResult<PackagingDto>> {
  return adminFetch<PackagingDto>('POST', PACKAGING_PATH, { body });
}

export function patchPackaging(
  id: string,
  version: number,
  body: PackagingPatchBody,
): Promise<AdminResult<PackagingDto>> {
  return adminFetch<PackagingDto>('PATCH', `${PACKAGING_PATH}/${id}`, { body, ifMatch: version });
}

export function deletePackaging(id: string, version: number): Promise<AdminResult<null>> {
  return adminFetch<null>('DELETE', `${PACKAGING_PATH}/${id}`, { ifMatch: version });
}
