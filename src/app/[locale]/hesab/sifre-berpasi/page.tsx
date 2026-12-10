import { PasswordReset } from '@/components/auth/PasswordReset';
import { AuthLayout, authMetadata } from '@/components/auth/AuthLayout';

type Props = { params: Promise<{ locale: string }> };

export const generateMetadata = ({ params }: Props) => authMetadata(params, 'reset');

export default function Page({ params }: Props) {
  return (
    <AuthLayout params={params} path="/hesab/sifre-berpasi" titleKey="reset">
      {() => <PasswordReset />}
    </AuthLayout>
  );
}
