import { Forbidden } from '@/components/admin/Forbidden';
import { GiftBoxesWorkspace } from '@/components/admin/giftboxes/GiftBoxesWorkspace';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Curated gift boxes (`/admin/hediyye-qutulari`). Needs catalog.read; editing needs catalog.write. */
export default async function GiftBoxesPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  return <GiftBoxesWorkspace canWrite={permissions.has('catalog.write')} />;
}
