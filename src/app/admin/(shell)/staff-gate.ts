import 'server-only';
import { headers } from 'next/headers';
import { getDb } from '@/server/context';
import { authenticateStaff } from '@/server/staff';

/**
 * Permission codes of the signed-in staff member, read through the same check the API uses. The
 * shell layout already requires a signed-in session; this only decides what the page may show.
 */
export async function staffPermissions(): Promise<ReadonlySet<string>> {
  const principal = await authenticateStaff(
    await getDb(),
    (await headers()).get('cookie'),
    new Date(),
    { permission: 'authenticated' },
  );
  return new Set<string>(principal.permissions);
}

/** Name, role and permission codes of the signed-in staff member (dashboard only). */
export async function staffPrincipal(): Promise<{
  fullName: string;
  roleName: string;
  permissions: ReadonlySet<string>;
}> {
  const principal = await authenticateStaff(
    await getDb(),
    (await headers()).get('cookie'),
    new Date(),
    { permission: 'authenticated' },
  );
  return {
    fullName: principal.fullName,
    roleName: principal.role.name,
    permissions: new Set<string>(principal.permissions),
  };
}
