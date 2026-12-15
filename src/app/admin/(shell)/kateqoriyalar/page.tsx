import { Forbidden } from '@/components/admin/Forbidden';
import { CatalogStub } from '@/components/admin/catalog/CatalogStub';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Route stub until its slice ships (`/admin/kateqoriyalar`). Needs catalog.read. */
export default async function CategoriesPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  return <CatalogStub area="categories" />;
}
