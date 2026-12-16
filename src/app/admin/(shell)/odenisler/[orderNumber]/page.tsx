import { notFound } from 'next/navigation';
import { Forbidden } from '@/components/admin/Forbidden';
import { OrderPayments } from '@/components/admin/payments/OrderPayments';
import { orderNumberParams } from '@/contracts/orders';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

/** Payments of one order. Needs payments.read; actions need payments.refund. */
export default async function OrderPaymentsPage({
  params,
}: {
  params: Promise<{ orderNumber: string }>;
}) {
  const permissions = await staffPermissions();
  if (!permissions.has('payments.read')) return <Forbidden />;
  const parsed = orderNumberParams.safeParse(await params);
  if (!parsed.success) notFound();
  return (
    <OrderPayments
      orderNumber={parsed.data.orderNumber}
      canRefund={permissions.has('payments.refund')}
    />
  );
}
