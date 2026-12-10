import { Forbidden } from '@/components/admin/Forbidden';
import { RolesWorkspace } from '@/components/admin/RolesWorkspace';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Roles and permission matrix (`/admin/rollar`). Needs staff.read; editing needs staff.manage. */
export default async function RolesPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('staff.read')) return <Forbidden />;
  return <RolesWorkspace canManage={permissions.has('staff.manage')} />;
}
