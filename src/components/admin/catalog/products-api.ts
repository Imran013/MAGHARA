// Typed calls for the products admin API (`/api/v1/admin/products`). Product and variant writes use
// different ETags: the product version covers translations, categories, media, attributes and the
// variant set; each variant has its own version. Wrap writes in `useStepUp()`.
import type {
  ProductCreateBody,
  ProductDto,
  ProductListItemDto,
  ProductPatchBody,
  VariantCreateBody,
  VariantDto,
  VariantPatchBody,
} from '@/contracts/catalog-products';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminResult } from '../admin-api';

export const PRODUCTS_PATH = '/api/v1/admin/products';

export type ProductsPage = Page<ProductListItemDto>;

export function getProduct(id: string): Promise<AdminResult<ProductDto>> {
  return adminFetch<ProductDto>('GET', `${PRODUCTS_PATH}/${id}`);
}

export function createProduct(body: ProductCreateBody): Promise<AdminResult<ProductDto>> {
  return adminFetch<ProductDto>('POST', PRODUCTS_PATH, { body });
}

export function patchProduct(
  id: string,
  version: number,
  body: ProductPatchBody,
): Promise<AdminResult<ProductDto>> {
  return adminFetch<ProductDto>('PATCH', `${PRODUCTS_PATH}/${id}`, { body, ifMatch: version });
}

export function deleteProduct(id: string, version: number): Promise<AdminResult<null>> {
  return adminFetch<null>('DELETE', `${PRODUCTS_PATH}/${id}`, { ifMatch: version });
}

export type ProductTransition = 'publish' | 'unpublish' | 'archive';

/** Lifecycle POST; acts on the saved aggregate and answers with the new product. */
export function transitionProduct(
  id: string,
  version: number,
  action: ProductTransition,
): Promise<AdminResult<ProductDto>> {
  return adminFetch<ProductDto>('POST', `${PRODUCTS_PATH}/${id}/${action}`, {
    body: {},
    ifMatch: version,
  });
}

/** Variant create sends the PRODUCT version (the variant set belongs to the product). */
export function createVariant(
  productId: string,
  productVersion: number,
  body: VariantCreateBody,
): Promise<AdminResult<VariantDto>> {
  return adminFetch<VariantDto>('POST', `${PRODUCTS_PATH}/${productId}/variants`, {
    body,
    ifMatch: productVersion,
  });
}

/** Variant patch sends the VARIANT version. */
export function patchVariant(
  productId: string,
  variantId: string,
  variantVersion: number,
  body: VariantPatchBody,
): Promise<AdminResult<VariantDto>> {
  return adminFetch<VariantDto>('PATCH', `${PRODUCTS_PATH}/${productId}/variants/${variantId}`, {
    body,
    ifMatch: variantVersion,
  });
}

/** Variant delete sends the VARIANT version. */
export function deleteVariant(
  productId: string,
  variantId: string,
  variantVersion: number,
): Promise<AdminResult<null>> {
  return adminFetch<null>('DELETE', `${PRODUCTS_PATH}/${productId}/variants/${variantId}`, {
    ifMatch: variantVersion,
  });
}
