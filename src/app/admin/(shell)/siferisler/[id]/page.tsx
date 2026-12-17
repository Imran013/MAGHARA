import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Forbidden } from '@/components/admin/Forbidden';
import { OrderDetail } from '@/components/admin/orders/OrderDetail';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

const params = z.strictObject({ id: z.uuid() });

/** One order. Needs orders.read; actions need orders.update / orders.cancel. */
export default async function OrderPage({ params: raw }: { params: Promise<{ id: string }> }) {
  const permissions = await staffPermissions();
  if (!permissions.has('orders.read')) return <Forbidden />;
  const parsed = params.safeParse(await raw);
  if (!parsed.success) notFound();
  return (
    <OrderDetail
      id={parsed.data.id}
      can={{
        update: permissions.has('orders.update'),
        cancel: permissions.has('orders.cancel'),
        payments: permissions.has('payments.read'),
        delivery: permissions.has('delivery.write'),
      }}
    />
  );
}
