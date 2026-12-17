import { Forbidden } from '@/components/admin/Forbidden';
import { PageEditor } from '@/components/admin/content/PageEditor';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

/** New page (`/admin/sehifeler/yeni`). Needs content.write. */
export default async function NewPagePage() {
  const permissions = await staffPermissions();
  if (!permissions.has('content.write')) return <Forbidden />;
  return <PageEditor id={null} canWrite />;
}
