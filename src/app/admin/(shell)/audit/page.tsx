import { AuditLog } from '@/components/admin/AuditLog';
import { Forbidden } from '@/components/admin/Forbidden';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Read-only audit log (`/admin/audit`). Needs audit.read. */
export default async function AuditPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('audit.read')) return <Forbidden />;
  return <AuditLog />;
}
