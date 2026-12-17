import { notFound } from 'next/navigation';
import { z } from 'zod';
import { CustomerDetail } from '@/components/admin/customers/CustomerDetail';
import { Forbidden } from '@/components/admin/Forbidden';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

const params = z.strictObject({ id: z.uuid() });

/** One customer. Needs customers.read; actions need customers.write. */
export default async function CustomerPage({ params: raw }: { params: Promise<{ id: string }> }) {
  const permissions = await staffPermissions();
  if (!permissions.has('customers.read')) return <Forbidden />;
  const parsed = params.safeParse(await raw);
  if (!parsed.success) notFound();
  return (
    <CustomerDetail
      id={parsed.data.id}
      can={{ write: permissions.has('customers.write'), orders: permissions.has('orders.read') }}
    />
  );
}
