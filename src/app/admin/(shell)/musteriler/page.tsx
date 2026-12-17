import { CustomersList } from '@/components/admin/customers/CustomersList';
import { Forbidden } from '@/components/admin/Forbidden';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Customers (`/admin/musteriler`). Needs customers.read; export needs customers.export. */
export default async function CustomersPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('customers.read')) return <Forbidden />;
  return <CustomersList canExport={permissions.has('customers.export')} />;
}
