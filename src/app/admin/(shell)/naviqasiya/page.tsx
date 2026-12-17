import { Forbidden } from '@/components/admin/Forbidden';
import { NavigationEditor } from '@/components/admin/content/NavigationEditor';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Header and footer menus (`/admin/naviqasiya`). Needs content.write. */
export default async function NavigationPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('content.write')) return <Forbidden />;
  return <NavigationEditor />;
}
