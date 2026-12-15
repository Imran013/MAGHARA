import { createPublicCatalogRoutes } from '@/server/catalog-public';

export const dynamic = 'force-dynamic';

export const GET = createPublicCatalogRoutes().categoriesList;
