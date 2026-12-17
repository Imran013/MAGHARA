import { Forbidden } from '@/components/admin/Forbidden';
import { PromotionsList } from '@/components/admin/promotions/PromotionsList';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Promotions (`/admin/promosiyalar`). Needs promotions.read; creating needs promotions.write. */
export default async function PromotionsPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('promotions.read')) return <Forbidden />;
  return <PromotionsList canWrite={permissions.has('promotions.write')} />;
}
