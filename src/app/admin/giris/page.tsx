import { SignInForm } from '@/components/admin/SignInForm';

export default async function AdminSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return (
    <main id="main">
      <SignInForm next={typeof next === 'string' ? next : undefined} />
    </main>
  );
}
