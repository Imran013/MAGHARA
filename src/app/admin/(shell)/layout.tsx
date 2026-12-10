import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SessionGuard } from '@/components/admin/SessionGuard';
import { StepUpProvider } from '@/components/admin/StepUp';
import { isSignedOutError } from '@/components/admin/session-gate';
import { AdminShell } from '@/components/layout/AdminShell';
import { getConfig } from '@/server/config';
import { getDb } from '@/server/context';
import { authenticateStaff } from '@/server/staff';
import type { ReactNode } from 'react';

export const dynamic = 'force-dynamic';

/**
 * Authorization gate for every signed-in admin page. Loads the staff principal through the same
 * check the API uses; the proxy is not the authorization layer. Signed out or half-verified
 * sessions go to the sign-in page.
 */
export default async function AdminShellLayout({ children }: { children: ReactNode }) {
  let principal;
  try {
    principal = await authenticateStaff(
      await getDb(),
      (await headers()).get('cookie'),
      new Date(),
      {
        permission: 'authenticated',
      },
    );
  } catch (error) {
    // Only "no usable session" goes to sign-in; database or other failures must surface as errors.
    if (isSignedOutError(error)) redirect('/admin/giris');
    throw error;
  }
  return (
    <AdminShell
      user={{ fullName: principal.fullName, roleName: principal.role.name }}
      permissions={[...principal.permissions].sort()}
      showEnvBadge={getConfig().APP_ENV !== 'production'}
    >
      <StepUpProvider>
        <SessionGuard />
        {children}
      </StepUpProvider>
    </AdminShell>
  );
}
