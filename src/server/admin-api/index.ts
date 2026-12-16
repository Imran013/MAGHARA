import 'server-only';
export { createAdminAuthRoutes, type AdminAuthRouteOptions } from './auth-routes';
export { createAdminStaffRoutes, type AdminStaffRouteOptions } from './staff-routes';
export {
  createAdminCatalogTaxonomyRoutes,
  type AdminCatalogTaxonomyRouteOptions,
} from './catalog-taxonomy-routes';
export {
  createAdminCatalogAttributeRoutes,
  type AdminCatalogAttributeRouteOptions,
} from './catalog-attribute-routes';
export { createAdminMediaRoutes, type AdminMediaRouteOptions } from './media-routes';
export { createAdminInventoryRoutes, type AdminInventoryRouteOptions } from './inventory-routes';
export {
  createAdminCatalogProductRoutes,
  type AdminCatalogProductRouteOptions,
} from './catalog-product-routes';
export { createAdminDeliveryRoutes, type AdminDeliveryRouteOptions } from './delivery-routes';
export { createAdminOrderRoutes, type AdminOrderRouteOptions } from './order-routes';
export { createAdminPaymentRoutes, type AdminPaymentRouteOptions } from './payment-routes';
