// Typed calls for the attributes admin API (`/api/v1/admin/attributes`). Attribute writes have no
// step-up rule; the caller still wraps them in `useStepUp()` so a surprise 401 is handled.
import type {
  AttributeCreateBody,
  AttributeDto,
  AttributePatchBody,
  OptionCreateBody,
  OptionOrderBody,
  OptionPatchBody,
} from '@/contracts/catalog-attributes';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminResult } from '../admin-api';

export const ATTRIBUTES_PATH = '/api/v1/admin/attributes';

export type AttributesPage = Page<AttributeDto>;

export function getAttribute(id: string): Promise<AdminResult<AttributeDto>> {
  return adminFetch<AttributeDto>('GET', `${ATTRIBUTES_PATH}/${id}`);
}

export function createAttribute(body: AttributeCreateBody): Promise<AdminResult<AttributeDto>> {
  return adminFetch<AttributeDto>('POST', ATTRIBUTES_PATH, { body });
}

export function patchAttribute(
  id: string,
  version: number,
  body: AttributePatchBody,
): Promise<AdminResult<AttributeDto>> {
  return adminFetch<AttributeDto>('PATCH', `${ATTRIBUTES_PATH}/${id}`, { body, ifMatch: version });
}

export function deleteAttribute(id: string, version: number): Promise<AdminResult<null>> {
  return adminFetch<null>('DELETE', `${ATTRIBUTES_PATH}/${id}`, { ifMatch: version });
}

// Option writes have no version of their own: each sends the parent attribute's `If-Match` and
// answers with the whole attribute, whose new `version` the caller must keep for the next call.
export function createOption(
  attributeId: string,
  version: number,
  body: OptionCreateBody,
): Promise<AdminResult<AttributeDto>> {
  return adminFetch<AttributeDto>('POST', `${ATTRIBUTES_PATH}/${attributeId}/options`, {
    body,
    ifMatch: version,
  });
}

export function patchOption(
  attributeId: string,
  optionId: string,
  version: number,
  body: OptionPatchBody,
): Promise<AdminResult<AttributeDto>> {
  return adminFetch<AttributeDto>(
    'PATCH',
    `${ATTRIBUTES_PATH}/${attributeId}/options/${optionId}`,
    { body, ifMatch: version },
  );
}

export function deleteOption(
  attributeId: string,
  optionId: string,
  version: number,
): Promise<AdminResult<AttributeDto>> {
  return adminFetch<AttributeDto>(
    'DELETE',
    `${ATTRIBUTES_PATH}/${attributeId}/options/${optionId}`,
    { ifMatch: version },
  );
}

export function reorderOptions(
  attributeId: string,
  version: number,
  body: OptionOrderBody,
): Promise<AdminResult<AttributeDto>> {
  return adminFetch<AttributeDto>('PUT', `${ATTRIBUTES_PATH}/${attributeId}/options/order`, {
    body,
    ifMatch: version,
  });
}
