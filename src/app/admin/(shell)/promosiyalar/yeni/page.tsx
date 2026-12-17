import { Forbidden } from '@/components/admin/Forbidden';
import { PromotionCreate } from '@/components/admin/promotions/PromotionCreate';
import { isoToBaku } from '@/components/admin/promotions/promotions-view';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

/** New promotion (`/admin/promosiyalar/yeni`). Needs promotions.write. */
export default async function NewPromotionPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('promotions.write')) return <Forbidden />;
  // Computed here so server and client render the same default start (Baku wall clock).
  return <PromotionCreate defaultStart={isoToBaku(new Date().toISOString())} />;
}
