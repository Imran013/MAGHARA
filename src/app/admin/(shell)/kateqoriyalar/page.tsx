import { Forbidden } from '@/components/admin/Forbidden';
import { CategoriesWorkspace } from '@/components/admin/catalog/CategoriesWorkspace';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Categories (`/admin/kateqoriyalar`). Needs catalog.read; editing needs catalog.write. */
export default async function CategoriesPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  return (
    <CategoriesWorkspace
      canWrite={permissions.has('catalog.write')}
      canPublish={permissions.has('catalog.publish')}
    />
  );
}
