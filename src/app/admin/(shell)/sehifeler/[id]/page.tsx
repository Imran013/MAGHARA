import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Forbidden } from '@/components/admin/Forbidden';
import { PageEditor } from '@/components/admin/content/PageEditor';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

const params = z.strictObject({ id: z.uuid() });

/** One page. Needs content.write. */
export default async function EditPagePage({ params: raw }: { params: Promise<{ id: string }> }) {
  const permissions = await staffPermissions();
  if (!permissions.has('content.write')) return <Forbidden />;
  const parsed = params.safeParse(await raw);
  if (!parsed.success) notFound();
  return <PageEditor id={parsed.data.id} canWrite />;
}
