import { Forbidden } from '@/components/admin/Forbidden';
import { BrandsWorkspace } from '@/components/admin/catalog/BrandsWorkspace';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Brands (`/admin/brendler`). Needs catalog.read; editing needs catalog.write. */
export default async function BrandsPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  return <BrandsWorkspace canWrite={permissions.has('catalog.write')} />;
}
