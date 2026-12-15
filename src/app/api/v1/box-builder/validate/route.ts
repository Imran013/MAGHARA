import { createBoxBuilderRoutes } from '@/lib/box-builder';

export const dynamic = 'force-dynamic';

export const POST = createBoxBuilderRoutes().validate;
