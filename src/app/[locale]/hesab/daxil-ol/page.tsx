import { LoginForm } from '@/components/auth/LoginForm';
import { AuthLayout, authMetadata } from '@/components/auth/AuthLayout';

type Props = { params: Promise<{ locale: string }> };

export const generateMetadata = ({ params }: Props) => authMetadata(params, 'login');

export default function Page({ params }: Props) {
  return (
    <AuthLayout params={params} path="/hesab/daxil-ol" titleKey="login">
      {() => <LoginForm />}
    </AuthLayout>
  );
}
