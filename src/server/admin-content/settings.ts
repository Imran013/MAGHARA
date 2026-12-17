import 'server-only';
import { eq } from 'drizzle-orm';
import { siteSettings } from '@/db/schema';
import {
  contactSettingsSchema,
  type AdminSettingsPatchBody,
  type AdminSettingsView,
  type ContactSettings,
} from '@/contracts/content';
import { writeAudit } from '../audit';
import { CONTENT_TAGS, readContactSettings } from '../content';
import type { Db } from '../context';
import { AppError, sanitizeText } from '../shared';
import { invalidateAfter, type ContentActor } from './common';

const view = (s: { value: ContactSettings; updatedAt: Date | null }): AdminSettingsView => ({
  contact: s.value,
  updatedAt: s.updatedAt?.toISOString() ?? null,
});

export async function getSettings(db: Db): Promise<AdminSettingsView> {
  return view(await readContactSettings(db));
}

/** Merges the given contact fields over the stored (or `[DEMO]` default) values. */
export async function patchSettings(
  db: Db,
  actor: ContentActor,
  body: AdminSettingsPatchBody,
): Promise<AdminSettingsView> {
  const result = await db.transaction(async (tx) => {
    // Serialise concurrent patches on the one row; the first insert is guarded by the key PK.
    const [row] = await tx
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, 'contact'))
      .for('update');
    const current = (await readContactSettings(tx)).value;
    const patch = Object.fromEntries(
      Object.entries(body.contact).map(([k, v]) => [k, sanitizeText(v as string).trim()]),
    );
    const merged = contactSettingsSchema.safeParse({ ...current, ...patch });
    if (!merged.success) {
      throw new AppError(
        'validation',
        'Request validation failed.',
        merged.error.issues.map((i) => ({
          pointer: `/contact/${i.path.join('/')}`,
          code: i.code,
          message: i.message,
        })),
      );
    }
    const [saved] = await tx
      .insert(siteSettings)
      .values({
        key: 'contact',
        value: merged.data,
        updatedByStaffId: actor.staffId,
        updatedAt: actor.now,
      })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: { value: merged.data, updatedByStaffId: actor.staffId, updatedAt: actor.now },
      })
      .returning();
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.staffId },
      permission: 'settings.write',
      action: 'settings.contact.update',
      entityType: 'site_settings',
      before: row ? { contact: current } : null,
      after: { contact: merged.data },
      metadata: { fields: Object.keys(body.contact) },
      request: actor.request,
    });
    return { value: merged.data, updatedAt: saved?.updatedAt ?? actor.now };
  });
  await invalidateAfter(actor, [CONTENT_TAGS.settings]);
  return view(result);
}
