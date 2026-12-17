import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Forbidden } from '@/components/admin/Forbidden';
import { PromotionDetail } from '@/components/admin/promotions/PromotionDetail';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

const params = z.strictObject({ id: z.uuid() });

/** One promotion. Needs promotions.read; edits, coupons and archiving need promotions.write. */
export default async function PromotionPage({ params: raw }: { params: Promise<{ id: string }> }) {
  const permissions = await staffPermissions();
  if (!permissions.has('promotions.read')) return <Forbidden />;
  const parsed = params.safeParse(await raw);
  if (!parsed.success) notFound();
  return <PromotionDetail id={parsed.data.id} canWrite={permissions.has('promotions.write')} />;
}
