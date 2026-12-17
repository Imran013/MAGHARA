import { Forbidden } from '@/components/admin/Forbidden';
import { HomeBlocks } from '@/components/admin/content/HomeBlocks';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Home page blocks (`/admin/ana-sehife`). Needs content.write. */
export default async function HomeBlocksPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('content.write')) return <Forbidden />;
  return <HomeBlocks />;
}
