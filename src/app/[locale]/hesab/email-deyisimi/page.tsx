import { ConfirmEmailChange } from '@/components/auth/ConfirmEmailChange';
import { AuthLayout, authMetadata } from '@/components/auth/AuthLayout';

type Props = { params: Promise<{ locale: string }> };

export const generateMetadata = ({ params }: Props) => authMetadata(params, 'emailChange');

export default function Page({ params }: Props) {
  return (
    <AuthLayout params={params} path="/hesab/email-deyisimi" titleKey="emailChange">
      {() => <ConfirmEmailChange />}
    </AuthLayout>
  );
}
