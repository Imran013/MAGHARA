import { Forbidden } from '@/components/admin/Forbidden';
import { GiftBoxEditor } from '@/components/admin/giftboxes/GiftBoxEditor';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

/** Gift box editor (`/admin/hediyye-qutulari/{id}`). Needs catalog.read; editing needs catalog.write. */
export default async function GiftBoxEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  const { id } = await params;
  return (
    <GiftBoxEditor
      id={id}
      canWrite={permissions.has('catalog.write')}
      canPublish={permissions.has('catalog.publish')}
    />
  );
}
