import { RegisterForm } from '@/components/auth/RegisterForm';
import { AuthLayout, authMetadata } from '@/components/auth/AuthLayout';

type Props = { params: Promise<{ locale: string }> };

export const generateMetadata = ({ params }: Props) => authMetadata(params, 'register');

export default function Page({ params }: Props) {
  return (
    <AuthLayout params={params} path="/hesab/qeydiyyat" titleKey="register">
      {() => <RegisterForm />}
    </AuthLayout>
  );
}
