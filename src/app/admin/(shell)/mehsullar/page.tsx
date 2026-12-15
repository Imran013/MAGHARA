import { Forbidden } from '@/components/admin/Forbidden';
import { ProductsWorkspace } from '@/components/admin/catalog/ProductsWorkspace';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Products list (`/admin/mehsullar`). Needs catalog.read; creating needs catalog.write. */
export default async function ProductsPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  return <ProductsWorkspace canWrite={permissions.has('catalog.write')} />;
}
