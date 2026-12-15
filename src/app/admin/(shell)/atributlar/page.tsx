import { Forbidden } from '@/components/admin/Forbidden';
import { AttributesWorkspace } from '@/components/admin/catalog/AttributesWorkspace';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Attributes (`/admin/atributlar`). Needs catalog.read; editing needs catalog.write. */
export default async function AttributesPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  return <AttributesWorkspace canWrite={permissions.has('catalog.write')} />;
}
