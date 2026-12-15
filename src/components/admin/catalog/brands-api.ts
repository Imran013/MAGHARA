// Typed calls for the brands admin API (`/api/v1/admin/brands`). Brands have no step-up rule; the
// caller still wraps writes in `useStepUp()` so a surprise 401 two-factor-required is handled.
import type { BrandDto } from '@/contracts/catalog-taxonomy';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminResult } from '../admin-api';

export const BRANDS_PATH = '/api/v1/admin/brands';

export function brandsListPath(q: string): string {
  return q === '' ? BRANDS_PATH : `${BRANDS_PATH}?${new URLSearchParams({ q }).toString()}`;
}

export type BrandsPage = Page<BrandDto>;

export function getBrand(id: string): Promise<AdminResult<BrandDto>> {
  return adminFetch<BrandDto>('GET', `${BRANDS_PATH}/${id}`);
}

export function createBrand(body: { name: string; slug?: string }): Promise<AdminResult<BrandDto>> {
  return adminFetch<BrandDto>('POST', BRANDS_PATH, { body });
}

export function patchBrand(
  id: string,
  version: number,
  body: { name?: string; slug?: string },
): Promise<AdminResult<BrandDto>> {
  return adminFetch<BrandDto>('PATCH', `${BRANDS_PATH}/${id}`, { body, ifMatch: version });
}

export function deleteBrand(id: string, version: number): Promise<AdminResult<null>> {
  return adminFetch<null>('DELETE', `${BRANDS_PATH}/${id}`, { ifMatch: version });
}
