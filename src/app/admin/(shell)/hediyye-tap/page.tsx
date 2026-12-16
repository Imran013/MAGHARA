import { DiscoveryWorkspace } from '@/components/admin/discovery/DiscoveryWorkspace';
import { Forbidden } from '@/components/admin/Forbidden';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Gift discovery flow (`/admin/hediyye-tap`). Needs catalog.read; editing needs discovery.write. */
export default async function DiscoveryPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  return <DiscoveryWorkspace canWrite={permissions.has('discovery.write')} />;
}
