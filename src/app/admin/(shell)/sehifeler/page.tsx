import { Forbidden } from '@/components/admin/Forbidden';
import { PagesList } from '@/components/admin/content/PagesList';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Content pages (`/admin/sehifeler`). Reads and writes both need content.write. */
export default async function PagesPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('content.write')) return <Forbidden />;
  return <PagesList canWrite />;
}
