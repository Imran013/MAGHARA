import { createPublicBoxRoutes } from '@/lib/storefront-boxes';

export const dynamic = 'force-dynamic';

export const GET = createPublicBoxRoutes().boxesList;
