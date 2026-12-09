import { checkDatabaseReadiness } from '@/server/context';
import { createReadyHandler } from './handler';

export const dynamic = 'force-dynamic';

export const GET = createReadyHandler(checkDatabaseReadiness);
