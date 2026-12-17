import { Forbidden } from '@/components/admin/Forbidden';
import { SettingsForm } from '@/components/admin/content/SettingsForm';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Contact settings (`/admin/ayarlar`). settings.read to view, settings.write (with step-up) to save. */
export default async function SettingsPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('settings.read')) return <Forbidden />;
  return <SettingsForm canWrite={permissions.has('settings.write')} />;
}
