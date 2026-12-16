import { Forbidden } from '@/components/admin/Forbidden';
import { PaymentsList } from '@/components/admin/payments/PaymentsList';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Payment attempts (`/admin/odenisler`). Needs payments.read. */
export default async function PaymentsPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('payments.read')) return <Forbidden />;
  return <PaymentsList />;
}
