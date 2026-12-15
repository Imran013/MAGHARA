import 'server-only';
import {
  productCreateBody,
  productListQuery,
  productParams,
  productPatchBody,
  variantCreateBody,
  variantParams,
  variantPatchBody,
} from '@/contracts/catalog-products';
import { emptyBody } from '@/contracts/staff-admin';
import {
  createProduct,
  createVariant,
  deleteProduct,
  deleteVariant,
  getProduct,
  getVariant,
  listProducts,
  transitionProduct,
  updateProduct,
  updateVariant,
  type ProductTransition,
  type PublishGate,
} from '../catalog';
import { decodeSecretKey, getConfig } from '../config';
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

export interface AdminCatalogProductRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
}

const notFound = () => new AppError('not-found', 'Not found.');

/** Gate callbacks the catalog module calls inside its write transaction. */
const gateOf = (ctx: Ctx): PublishGate => ({
  requirePublish: () => requirePublish(ctx),
  requireStepUp: () => requirePublishStepUp(ctx),
});

/**
 * HTTP adapters for products and variants (plan docs/architecture/m2-catalog-admin-plan.md
 * section 3.6). Thin: parse, call the catalog module, map the outcome. The conditional step-up
 * (restricted -> not restricted) lives in `updateProduct` and runs inside its transaction.
 */
export function createAdminCatalogProductRoutes(options: AdminCatalogProductRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);
  const withEtag = (version: number): HeadersInit => ({ etag: etag(version) });

  const productsList = defineRoute({
    route: '/api/v1/admin/products',
    auth: 'staff',
    permission: 'catalog.read',
    input: { query: productListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listProducts(ctx.db, cursorKey(), query)),
  });

  const productCreate = defineRoute({
    route: '/api/v1/admin/products',
    auth: 'staff',
    permission: 'catalog.write',
    input: { body: productCreateBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const id = await createProduct(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        body,
      );
      const product = await getProduct(ctx.db, id);
      if (!product) throw notFound();
      return json(product, {
        status: 201,
        headers: { ...withEtag(product.version), location: `/api/v1/admin/products/${id}` },
      });
    },
  });

  const productGet = defineRoute({
    route: '/api/v1/admin/products/{id}',
    auth: 'staff',
    permission: 'catalog.read',
    input: { params: productParams },
    ...deps,
    handler: async ({ ctx, params }) => {
      const product = await getProduct(ctx.db, params.id);
      if (!product) throw notFound();
      return json(product, { headers: withEtag(product.version) });
    },
  });

  const productPatch = defineRoute({
    route: '/api/v1/admin/products/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: productParams, body: productPatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      await updateProduct(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
        gateOf(ctx),
      );
      const product = await getProduct(ctx.db, params.id);
      if (!product) throw notFound();
      return json(product, { headers: withEtag(product.version) });
    },
  });

  const productDelete = defineRoute({
    route: '/api/v1/admin/products/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: productParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      await deleteProduct(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
      );
      return new Response(null, { status: 204 });
    },
  });

  const productPublish = defineRoute({
    route: '/api/v1/admin/products/{id}/publish',
    auth: 'staff',
    permission: 'catalog.publish',
    input: { params: productParams, body: emptyBody },
    ...deps,
    handler: ({ ctx, request, params, clientIp }) =>
      transition(ctx, request, params.id, clientIp, 'publish'),
  });

  const productUnpublish = defineRoute({
    route: '/api/v1/admin/products/{id}/unpublish',
    auth: 'staff',
    permission: 'catalog.publish',
    input: { params: productParams, body: emptyBody },
    ...deps,
    handler: ({ ctx, request, params, clientIp }) =>
      transition(ctx, request, params.id, clientIp, 'unpublish'),
  });

  const productArchive = defineRoute({
    route: '/api/v1/admin/products/{id}/archive',
    auth: 'staff',
    permission: 'catalog.publish',
    input: { params: productParams, body: emptyBody },
    ...deps,
    handler: ({ ctx, request, params, clientIp }) =>
      transition(ctx, request, params.id, clientIp, 'archive'),
  });

  async function transition(
    ctx: Ctx,
    request: Request,
    id: string,
    clientIp: string | undefined,
    action: ProductTransition,
  ): Promise<Response> {
    await transitionProduct(
      ctx.db,
      requestMeta(ctx, request, clientIp),
      staffOf(ctx),
      id,
      ifMatchVersion(request),
      action,
    );
    const product = await getProduct(ctx.db, id);
    if (!product) throw notFound();
    return json(product, { headers: withEtag(product.version) });
  }

  const variantCreateRoute = defineRoute({
    route: '/api/v1/admin/products/{id}/variants',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: productParams, body: variantCreateBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const variantId = await createVariant(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
      );
      const product = await getProduct(ctx.db, params.id);
      if (!product) throw notFound();
      return json(product, {
        status: 201,
        headers: {
          ...withEtag(product.version),
          location: `/api/v1/admin/products/${params.id}/variants/${variantId}`,
        },
      });
    },
  });

  const variantPatch = defineRoute({
    route: '/api/v1/admin/products/{id}/variants/{variantId}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: variantParams, body: variantPatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      await updateVariant(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        params.variantId,
        ifMatchVersion(request),
        body,
      );
      const variant = await getVariant(ctx.db, params.id, params.variantId);
      if (!variant) throw notFound();
      return json(variant, { headers: withEtag(variant.version) });
    },
  });

  const variantDelete = defineRoute({
    route: '/api/v1/admin/products/{id}/variants/{variantId}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: variantParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      await deleteVariant(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        params.variantId,
        ifMatchVersion(request),
      );
      return new Response(null, { status: 204 });
    },
  });

  return {
    productsList,
    productCreate,
    productGet,
    productPatch,
    productDelete,
    productPublish,
    productUnpublish,
    productArchive,
    variantCreate: variantCreateRoute,
    variantPatch,
    variantDelete,
  };
}
