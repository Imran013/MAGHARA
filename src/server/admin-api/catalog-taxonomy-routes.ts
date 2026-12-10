import 'server-only';
import {
  brandCreateBody,
  brandListQuery,
  brandPatchBody,
  categoryCreateBody,
  categoryOrderBody,
  categoryPatchBody,
} from '@/contracts/catalog-taxonomy';
import { idParams } from '@/contracts/staff-admin';
import {
  createBrand,
  createCategory,
  deleteBrand,
  deleteCategory,
  getBrand,
  getCategory,
  listBrands,
  listCategories,
  reorderCategories,
  updateBrand,
  updateCategory,
  type PublishGate,
} from '../catalog';
import type { Ctx } from '../context';
import { defineRoute, json, type RouteDeps } from '../http';
import { AppError } from '../shared';
import {
  etag,
  ifMatchVersion,
  requestMeta,
  requirePublish,
  requirePublishStepUp,
  staffOf,
} from './common';

export interface AdminCatalogTaxonomyRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
}

const notFound = () => new AppError('not-found', 'Not found.');

/** Gate callbacks the catalog module calls inside its write transaction. */
const gateOf = (ctx: Ctx): PublishGate => ({
  requirePublish: () => requirePublish(ctx),
  requireStepUp: () => requirePublishStepUp(ctx),
});

/**
 * HTTP adapters for categories and brands (plan docs/architecture/m2-catalog-admin-plan.md
 * sections 3.1 and 3.2). Thin: parse, call the catalog module, map the outcome. Value-dependent
 * step-up rules (age restriction) live in the module and run inside the write transaction.
 */
export function createAdminCatalogTaxonomyRoutes(options: AdminCatalogTaxonomyRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const withEtag = (version: number): HeadersInit => ({ etag: etag(version) });

  // ---- Categories --------------------------------------------------------------------------

  const categoriesList = defineRoute({
    route: '/api/v1/admin/categories',
    auth: 'staff',
    permission: 'catalog.read',
    ...deps,
    handler: async ({ ctx }) => json({ items: await listCategories(ctx.db), nextCursor: null }),
  });

  const categoryCreate = defineRoute({
    route: '/api/v1/admin/categories',
    auth: 'staff',
    permission: 'catalog.write',
    input: { body: categoryCreateBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const category = await createCategory(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        body,
        gateOf(ctx),
      );
      return json(category, {
        status: 201,
        headers: {
          ...withEtag(category.version),
          location: `/api/v1/admin/categories/${category.id}`,
        },
      });
    },
  });

  const categoryGet = defineRoute({
    route: '/api/v1/admin/categories/{id}',
    auth: 'staff',
    permission: 'catalog.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => {
      const category = await getCategory(ctx.db, params.id);
      if (!category) throw notFound();
      return json(category, { headers: withEtag(category.version) });
    },
  });

  const categoryPatch = defineRoute({
    route: '/api/v1/admin/categories/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams, body: categoryPatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const category = await updateCategory(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
        gateOf(ctx),
      );
      return json(category, { headers: withEtag(category.version) });
    },
  });

  const categoryDelete = defineRoute({
    route: '/api/v1/admin/categories/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      await deleteCategory(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
      );
      return new Response(null, { status: 204 });
    },
  });

  const categoriesOrder = defineRoute({
    route: '/api/v1/admin/categories/order',
    auth: 'staff',
    permission: 'catalog.write',
    input: { body: categoryOrderBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) =>
      json(
        await reorderCategories(ctx.db, requestMeta(ctx, request, clientIp), staffOf(ctx), body),
      ),
  });

  // ---- Brands ------------------------------------------------------------------------------

  const brandsList = defineRoute({
    route: '/api/v1/admin/brands',
    auth: 'staff',
    permission: 'catalog.read',
    input: { query: brandListQuery },
    ...deps,
    handler: async ({ ctx, query }) =>
      json({ items: await listBrands(ctx.db, query), nextCursor: null }),
  });

  const brandCreate = defineRoute({
    route: '/api/v1/admin/brands',
    auth: 'staff',
    permission: 'catalog.write',
    input: { body: brandCreateBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const brand = await createBrand(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        body,
      );
      return json(brand, {
        status: 201,
        headers: { ...withEtag(brand.version), location: `/api/v1/admin/brands/${brand.id}` },
      });
    },
  });

  const brandGet = defineRoute({
    route: '/api/v1/admin/brands/{id}',
    auth: 'staff',
    permission: 'catalog.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => {
      const brand = await getBrand(ctx.db, params.id);
      if (!brand) throw notFound();
      return json(brand, { headers: withEtag(brand.version) });
    },
  });

  const brandPatch = defineRoute({
    route: '/api/v1/admin/brands/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams, body: brandPatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const brand = await updateBrand(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
      );
      return json(brand, { headers: withEtag(brand.version) });
    },
  });

  const brandDelete = defineRoute({
    route: '/api/v1/admin/brands/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      await deleteBrand(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
      );
      return new Response(null, { status: 204 });
    },
  });

  return {
    categoriesList,
    categoryCreate,
    categoryGet,
    categoryPatch,
    categoryDelete,
    categoriesOrder,
    brandsList,
    brandCreate,
    brandGet,
    brandPatch,
    brandDelete,
  };
}
