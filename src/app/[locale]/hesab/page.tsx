import { AccountPanel } from '@/components/auth/AccountPanel';
import { AuthLayout, authMetadata } from '@/components/auth/AuthLayout';

type Props = { params: Promise<{ locale: string }> };

export const generateMetadata = ({ params }: Props) => authMetadata(params, 'account');

export default function Page({ params }: Props) {
  return (
    <AuthLayout params={params} path="/hesab" titleKey="account">
      {() => <AccountPanel />}
    </AuthLayout>
  );
}
