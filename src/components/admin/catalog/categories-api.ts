// Typed calls for the categories admin API (`/api/v1/admin/categories`). Wrap writes in `useStepUp()`:
// the age-restriction rules answer 401 `two-factor-required` and the call is retried once.
import type {
  CategoryCreateBody,
  CategoryDto,
  CategoryOrderBody,
  CategoryOrderResult,
  CategoryPatchBody,
} from '@/contracts/catalog-taxonomy';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminResult } from '../admin-api';

export const CATEGORIES_PATH = '/api/v1/admin/categories';

export type CategoriesPage = Page<CategoryDto>;

export function getCategory(id: string): Promise<AdminResult<CategoryDto>> {
  return adminFetch<CategoryDto>('GET', `${CATEGORIES_PATH}/${id}`);
}

export function createCategory(body: CategoryCreateBody): Promise<AdminResult<CategoryDto>> {
  return adminFetch<CategoryDto>('POST', CATEGORIES_PATH, { body });
}

export function patchCategory(
  id: string,
  version: number,
  body: CategoryPatchBody,
): Promise<AdminResult<CategoryDto>> {
  return adminFetch<CategoryDto>('PATCH', `${CATEGORIES_PATH}/${id}`, { body, ifMatch: version });
}

export function deleteCategory(id: string, version: number): Promise<AdminResult<null>> {
  return adminFetch<null>('DELETE', `${CATEGORIES_PATH}/${id}`, { ifMatch: version });
}

export function reorderCategories(
  body: CategoryOrderBody,
): Promise<AdminResult<CategoryOrderResult>> {
  return adminFetch<CategoryOrderResult>('PUT', `${CATEGORIES_PATH}/order`, { body });
}
