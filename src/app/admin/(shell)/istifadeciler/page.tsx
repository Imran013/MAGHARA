import { Forbidden } from '@/components/admin/Forbidden';
import { StaffDirectory } from '@/components/admin/StaffDirectory';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Staff users (`/admin/istifadeciler`). Needs staff.read; staff.manage unlocks invite and row actions. */
export default async function StaffPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('staff.read')) return <Forbidden />;
  return <StaffDirectory canManage={permissions.has('staff.manage')} />;
}
