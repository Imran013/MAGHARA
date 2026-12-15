import { Forbidden } from '@/components/admin/Forbidden';
import { ProductCreateForm } from '@/components/admin/catalog/ProductCreateForm';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

/** New product (`/admin/mehsullar/yeni`). Needs catalog.write. */
export default async function NewProductPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.write')) return <Forbidden />;
  return <ProductCreateForm />;
}
