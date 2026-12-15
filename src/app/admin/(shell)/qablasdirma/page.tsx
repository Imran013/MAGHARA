import { Forbidden } from '@/components/admin/Forbidden';
import { PackagingWorkspace } from '@/components/admin/packaging/PackagingWorkspace';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Packaging options (`/admin/qablasdirma`). Needs catalog.read; editing needs catalog.write. */
export default async function PackagingPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  return (
    <PackagingWorkspace
      canWrite={permissions.has('catalog.write')}
      canSeeStock={permissions.has('inventory.read')}
    />
  );
}
