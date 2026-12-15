import { Forbidden } from '@/components/admin/Forbidden';
import { GiftBoxEditor } from '@/components/admin/giftboxes/GiftBoxEditor';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

/** New gift box (`/admin/hediyye-qutulari/yeni`). Needs catalog.write. */
export default async function NewGiftBoxPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.write')) return <Forbidden />;
  return <GiftBoxEditor id={null} canWrite canPublish={false} />;
}
