// Typed calls for the gift box admin API (`/api/v1/admin/gift-boxes`). Every write on an existing box
// carries the product version in `If-Match`; wrap writes in `useStepUp()`.
import type {
  GiftBoxCreateBody,
  GiftBoxDto,
  GiftBoxListItemDto,
  GiftBoxPatchBody,
} from '@/lib/giftboxes/contract';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminResult } from '../admin-api';

export const GIFT_BOXES_PATH = '/api/v1/admin/gift-boxes';

export type GiftBoxesPage = Page<GiftBoxListItemDto>;
export type GiftBoxTransition = 'publish' | 'unpublish' | 'archive';

export function giftBoxesListPath(filters: { q: string; status: string | null }): string {
  const search = new URLSearchParams();
  if (filters.q !== '') search.set('q', filters.q);
  if (filters.status !== null) search.set('status', filters.status);
  const text = search.toString();
  return text === '' ? GIFT_BOXES_PATH : `${GIFT_BOXES_PATH}?${text}`;
}

export function getGiftBox(id: string): Promise<AdminResult<GiftBoxDto>> {
  return adminFetch<GiftBoxDto>('GET', `${GIFT_BOXES_PATH}/${id}`);
}

export function createGiftBox(body: GiftBoxCreateBody): Promise<AdminResult<GiftBoxDto>> {
  return adminFetch<GiftBoxDto>('POST', GIFT_BOXES_PATH, { body });
}

export function patchGiftBox(
  id: string,
  version: number,
  body: GiftBoxPatchBody,
): Promise<AdminResult<GiftBoxDto>> {
  return adminFetch<GiftBoxDto>('PATCH', `${GIFT_BOXES_PATH}/${id}`, { body, ifMatch: version });
}

export function deleteGiftBox(id: string, version: number): Promise<AdminResult<null>> {
  return adminFetch<null>('DELETE', `${GIFT_BOXES_PATH}/${id}`, { ifMatch: version });
}

export function transitionGiftBox(
  id: string,
  version: number,
  action: GiftBoxTransition,
): Promise<AdminResult<unknown>> {
  return adminFetch<unknown>('POST', `${GIFT_BOXES_PATH}/${id}/${action}`, {
    body: {},
    ifMatch: version,
  });
}
