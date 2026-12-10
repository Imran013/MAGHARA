import { VerifyEmail } from '@/components/auth/VerifyEmail';
import { AuthLayout, authMetadata } from '@/components/auth/AuthLayout';

type Props = { params: Promise<{ locale: string }> };

export const generateMetadata = ({ params }: Props) => authMetadata(params, 'verify');

export default function Page({ params }: Props) {
  return (
    <AuthLayout params={params} path="/hesab/tesdiq" titleKey="verify">
      {() => <VerifyEmail />}
    </AuthLayout>
  );
}
