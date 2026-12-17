import { DeleteAccountSection } from '@/components/account/DeleteAccountSection';
import { AccountPanel } from '@/components/auth/AccountPanel';
import { AuthLayout, authMetadata } from '@/components/auth/AuthLayout';
import { OrderHistory } from '@/components/orders/OrderHistory';

type Props = { params: Promise<{ locale: string }> };

export const generateMetadata = ({ params }: Props) => authMetadata(params, 'account');

export default function Page({ params }: Props) {
  return (
    <AuthLayout params={params} path="/hesab" titleKey="account">
      {() => (
        <>
          <AccountPanel />
          <OrderHistory />
          <DeleteAccountSection />
        </>
      )}
    </AuthLayout>
  );
}
