import 'server-only';
import { and, asc, count, desc, eq, inArray, ne } from 'drizzle-orm';
import {
  attributes,
  discoveryFlows,
  discoveryStepOptionTranslations,
  discoveryStepOptions,
  discoveryStepTranslations,
  discoverySteps,
} from '@/db/schema';
import {
  MAX_DISCOVERY_STEPS,
  type DiscoveryFlowCreateBody,
  type DiscoveryFlowDto,
  type DiscoveryFlowPatchBody,
  type DiscoveryFlowSummaryDto,
  type DiscoverySelection,
  type DiscoveryStatus,
  type DiscoveryStepBody,
  type DiscoveryStepDto,
  type DiscoveryStepOrderBody,
  type DiscoveryStepType,
} from '@/contracts/discovery';
import { writeAudit } from '@/server/audit';
import type { Db, StaffPrincipal } from '@/server/context';
import { countMatches, stepCondition, subtreesFor } from '@/server/discovery/match';
import { AppError, pgViolation } from '@/server/shared';
import type { AuthRequest } from '@/server/staff';

export interface WriteContext {
  readonly db: Db;
  readonly req: AuthRequest;
  readonly actor: StaffPrincipal;
}

type FlowRow = typeof discoveryFlows.$inferSelect;

const notFound = () => new AppError('not-found', 'Not found.');
const stale = () =>
  new AppError('version-mismatch', 'The discovery flow was changed by someone else.');
const fieldError = (pointer: string, code: string, detail: string, message: string) =>
  new AppError('validation', detail, [{ pointer, code, message }]);
const badReference = (pointer: string, code: string, detail: string) =>
  fieldError(pointer, code, detail, 'Seçilmiş dəyər tapılmadı və ya uyğun deyil.');

// ---- reads -----------------------------------------------------------------------------------

/** Steps of one flow with options and translations, in order. No match counts. */
async function readSteps(db: Db, flowId: string) {
  const steps = await db
    .select()
    .from(discoverySteps)
    .where(eq(discoverySteps.flowId, flowId))
    .orderBy(asc(discoverySteps.position), asc(discoverySteps.id));
  const stepIds = steps.map((s) => s.id);
  if (stepIds.length === 0) return [];
  const stepTexts = await db
    .select()
    .from(discoveryStepTranslations)
    .where(inArray(discoveryStepTranslations.stepId, stepIds));
  const options = await db
    .select()
    .from(discoveryStepOptions)
    .where(inArray(discoveryStepOptions.stepId, stepIds))
    .orderBy(asc(discoveryStepOptions.position), asc(discoveryStepOptions.id));
  const labels = options.length
    ? await db
        .select()
        .from(discoveryStepOptionTranslations)
        .where(
          inArray(
            discoveryStepOptionTranslations.optionId,
            options.map((o) => o.id),
          ),
        )
    : [];
  return steps.map((s) => {
    const text = (locale: string) => {
      const t = stepTexts.find((x) => x.stepId === s.id && x.locale === locale);
      return t ? { title: t.title, helperText: t.helperText } : null;
    };
    return {
      id: s.id,
      type: s.type as DiscoveryStepType,
      attributeId: s.attributeId,
      selection: s.selection as DiscoverySelection,
      isSkippable: s.isSkippable,
      translations: { az: text('az'), en: text('en') },
      options: options
        .filter((o) => o.stepId === s.id)
        .map((o) => {
          const label = (locale: string) => {
            const l = labels.find((x) => x.optionId === o.id && x.locale === locale);
            return l ? { label: l.label } : null;
          };
          return {
            id: o.id,
            isActive: o.isActive,
            mediaId: o.mediaId,
            attributeOptionId: o.attributeOptionId,
            categoryId: o.categoryId,
            minMinor: o.minMinor,
            maxMinor: o.maxMinor,
            translations: { az: label('az'), en: label('en') },
          };
        }),
    };
  });
}

const flowFields = (f: FlowRow) => ({
  id: f.id,
  name: f.name,
  status: f.status as DiscoveryStatus,
  version: f.version,
  createdAt: f.createdAt.toISOString(),
  updatedAt: f.updatedAt.toISOString(),
});

export async function getFlow(db: Db, id: string): Promise<DiscoveryFlowDto> {
  const [flow] = await db.select().from(discoveryFlows).where(eq(discoveryFlows.id, id));
  if (!flow) throw notFound();
  const steps = await readSteps(db, id);
  const subtrees = await subtreesFor(
    db,
    steps.flatMap((s) => s.options),
  );
  const withCounts: DiscoveryStepDto[] = [];
  for (const s of steps) {
    const options: DiscoveryStepDto['options'][number][] = [];
    for (const o of s.options) {
      options.push({
        ...o,
        matchingProducts: await countMatches(db, [stepCondition([o], subtrees)]),
      });
    }
    withCounts.push({ ...s, options });
  }
  return { ...flowFields(flow), steps: withCounts };
}

export async function listFlows(db: Db): Promise<DiscoveryFlowSummaryDto[]> {
  const flows = await db
    .select()
    .from(discoveryFlows)
    .orderBy(desc(discoveryFlows.createdAt), desc(discoveryFlows.id));
  const counts = await db
    .select({ flowId: discoverySteps.flowId, n: count() })
    .from(discoverySteps)
    .groupBy(discoverySteps.flowId);
  return flows.map((f) => ({
    ...flowFields(f),
    stepCount: counts.find((c) => c.flowId === f.id)?.n ?? 0,
  }));
}

// ---- write helpers ---------------------------------------------------------------------------

const snapshot = async (tx: Db, flow: FlowRow) => ({
  name: flow.name,
  status: flow.status,
  steps: await readSteps(tx, flow.id),
});

/** Activation rules: at least one step and two active options in every step. */
async function assertComplete(tx: Db, flowId: string): Promise<void> {
  const steps = await readSteps(tx, flowId);
  if (steps.length === 0) {
    throw fieldError(
      '/body/steps',
      'no-steps',
      'An active flow needs at least one step.',
      'Ən azı bir addım lazımdır.',
    );
  }
  const short = steps.filter((s) => s.options.filter((o) => o.isActive).length < 2);
  if (short.length > 0) {
    throw new AppError(
      'validation',
      'Every step of an active flow needs at least two active options.',
      short.map((s) => ({
        pointer: `/steps/${s.id}/options`,
        code: 'too-few-options',
        message: 'Ən azı iki aktiv seçim lazımdır.',
      })),
    );
  }
}

function mapConstraint(error: unknown): AppError | undefined {
  const v = pgViolation(error);
  if (!v) return undefined;
  if (v.code === '23505' && v.constraint === 'discovery_flows_one_active_uq') {
    return new AppError('conflict', 'Another flow was activated at the same time. Try again.');
  }
  if (v.code === '23503') {
    if (v.constraint === 'discovery_step_options_attribute_option_fk') {
      return badReference(
        '/body/options',
        'attribute-option-not-found',
        'An option does not belong to the step attribute.',
      );
    }
    if (v.constraint === 'discovery_step_options_category_id_fk') {
      return badReference('/body/options', 'category-not-found', 'Category not found.');
    }
    if (v.constraint === 'discovery_step_options_media_id_fk') {
      return badReference('/body/options', 'media-not-found', 'Media asset not found.');
    }
  }
  return undefined;
}

/**
 * Locks the flow, checks `If-Match`, applies `change`, re-checks the activation rules when the flow
 * stays active, bumps the flow version and writes the audit row, all in one transaction.
 */
async function mutateFlow(
  { db, req, actor }: WriteContext,
  id: string,
  expectedVersion: number,
  action: string,
  change: (tx: Db, flow: FlowRow) => Promise<Partial<FlowRow> & { previousActiveId?: string }>,
): Promise<DiscoveryFlowDto> {
  try {
    await db.transaction(async (tx) => {
      const [flow] = await tx
        .select()
        .from(discoveryFlows)
        .where(eq(discoveryFlows.id, id))
        .for('update');
      if (!flow) throw notFound();
      if (flow.version !== expectedVersion) throw stale();
      const before = await snapshot(tx, flow);
      const { previousActiveId, ...patch } = await change(tx, flow);
      // Always written, so step and option edits also bump the flow version.
      const [after] = await tx
        .update(discoveryFlows)
        .set({ ...patch, updatedAt: req.now })
        .where(eq(discoveryFlows.id, id))
        .returning();
      if (!after) throw notFound();
      if (after.status === 'active') await assertComplete(tx, id);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'discovery.write',
        action,
        entityType: 'discovery_flow',
        entityId: id,
        before,
        after: await snapshot(tx, after),
        ...(previousActiveId ? { metadata: { previousActiveId } } : {}),
        request: req,
      });
    });
  } catch (error) {
    throw mapConstraint(error) ?? error;
  }
  return getFlow(db, id);
}

// ---- flow writes -----------------------------------------------------------------------------

export async function createFlow(
  { db, req, actor }: WriteContext,
  body: DiscoveryFlowCreateBody,
): Promise<DiscoveryFlowDto> {
  const id = await db.transaction(async (tx) => {
    const [row] = await tx.insert(discoveryFlows).values({ name: body.name }).returning();
    if (!row) throw new Error('flow insert returned no row');
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.userId },
      permission: 'discovery.write',
      action: 'discovery_flow.create',
      entityType: 'discovery_flow',
      entityId: row.id,
      after: { name: row.name, status: row.status },
      request: req,
    });
    return row.id;
  });
  return getFlow(db, id);
}

export const updateFlow = (
  w: WriteContext,
  id: string,
  version: number,
  patch: DiscoveryFlowPatchBody,
) =>
  mutateFlow(w, id, version, 'discovery_flow.update', async () => ({
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
  }));

export const activateFlow = (w: WriteContext, id: string, version: number) =>
  mutateFlow(w, id, version, 'discovery_flow.activate', async (tx) => {
    // The old flow is archived first: the one-active index is checked per statement.
    const [previous] = await tx
      .update(discoveryFlows)
      .set({ status: 'archived' })
      .where(and(eq(discoveryFlows.status, 'active'), ne(discoveryFlows.id, id)))
      .returning({ id: discoveryFlows.id });
    return { status: 'active', ...(previous ? { previousActiveId: previous.id } : {}) };
  });

export async function deleteFlow(
  { db, req, actor }: WriteContext,
  id: string,
  expectedVersion: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [flow] = await tx
      .select()
      .from(discoveryFlows)
      .where(eq(discoveryFlows.id, id))
      .for('update');
    if (!flow) throw notFound();
    if (flow.version !== expectedVersion) throw stale();
    if (flow.status === 'active') {
      throw new AppError('conflict', 'The active flow cannot be deleted; archive it first.', [
        { pointer: '/params/id', code: 'flow-active', message: 'Aktiv axın silinə bilməz.' },
      ]);
    }
    const before = await snapshot(tx, flow);
    await tx.delete(discoveryFlows).where(eq(discoveryFlows.id, id));
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.userId },
      permission: 'discovery.write',
      action: 'discovery_flow.delete',
      entityType: 'discovery_flow',
      entityId: id,
      before,
      request: req,
    });
  });
}

// ---- step writes -----------------------------------------------------------------------------

async function assertDiscoveryAttribute(tx: Db, attributeId: string): Promise<void> {
  const [a] = await tx
    .select({ type: attributes.type, isDiscovery: attributes.isDiscovery })
    .from(attributes)
    .where(eq(attributes.id, attributeId));
  if (!a?.isDiscovery || (a.type !== 'single_select' && a.type !== 'multi_select')) {
    throw badReference(
      '/body/attributeId',
      'attribute-not-discovery',
      'The attribute must be a select attribute enabled for discovery.',
    );
  }
}

const stepColumns = (body: DiscoveryStepBody) => ({
  type: body.type,
  attributeId: body.type === 'attribute' ? body.attributeId : null,
  selection: body.selection,
  isSkippable: body.isSkippable ?? true,
});

/** Writes translations and the full ordered option list of a step that has no options yet. */
async function writeStepContent(
  tx: Db,
  stepId: string,
  body: DiscoveryStepBody,
  keptIds: ReadonlySet<string>,
): Promise<void> {
  await tx.delete(discoveryStepTranslations).where(eq(discoveryStepTranslations.stepId, stepId));
  for (const locale of ['az', 'en'] as const) {
    const t = body.translations[locale];
    if (t) {
      await tx
        .insert(discoveryStepTranslations)
        .values({ stepId, locale, title: t.title, helperText: t.helperText || null });
    }
  }
  const used = new Set<string>();
  for (const [position, o] of body.options.entries()) {
    if (o.id !== undefined && (!keptIds.has(o.id) || used.has(o.id))) {
      throw badReference(
        `/body/options/${position}/id`,
        'option-not-found',
        'An option id is unknown for this step or repeated.',
      );
    }
    if (o.id !== undefined) used.add(o.id);
    const [inserted] = await tx
      .insert(discoveryStepOptions)
      .values({
        // New ids come from the column default (UUIDv7); only kept ids are written back.
        ...(o.id !== undefined ? { id: o.id } : {}),
        stepId,
        stepType: body.type,
        stepAttributeId: body.type === 'attribute' ? body.attributeId : null,
        position,
        isActive: o.isActive ?? true,
        mediaId: o.mediaId ?? null,
        attributeOptionId: 'attributeOptionId' in o ? o.attributeOptionId : null,
        categoryId: 'categoryId' in o ? o.categoryId : null,
        minMinor: 'minMinor' in o ? (o.minMinor ?? null) : null,
        maxMinor: 'maxMinor' in o ? (o.maxMinor ?? null) : null,
      })
      .returning({ id: discoveryStepOptions.id });
    if (!inserted) throw new Error('option insert returned no row');
    for (const locale of ['az', 'en'] as const) {
      const t = o.translations[locale];
      if (t) {
        await tx
          .insert(discoveryStepOptionTranslations)
          .values({ optionId: inserted.id, locale, label: t.label });
      }
    }
  }
}

export const createStep = (
  w: WriteContext,
  flowId: string,
  version: number,
  body: DiscoveryStepBody,
) =>
  mutateFlow(w, flowId, version, 'discovery_step.create', async (tx) => {
    const existing = await tx
      .select({ position: discoverySteps.position })
      .from(discoverySteps)
      .where(eq(discoverySteps.flowId, flowId));
    if (existing.length >= MAX_DISCOVERY_STEPS) {
      throw fieldError(
        '/body',
        'too-many-steps',
        `A flow can have at most ${MAX_DISCOVERY_STEPS} steps.`,
        'Addımların sayı həddi keçir.',
      );
    }
    if (body.type === 'attribute') await assertDiscoveryAttribute(tx, body.attributeId);
    const [step] = await tx
      .insert(discoverySteps)
      .values({
        flowId,
        position: Math.max(-1, ...existing.map((s) => s.position)) + 1,
        ...stepColumns(body),
      })
      .returning({ id: discoverySteps.id });
    if (!step) throw new Error('step insert returned no row');
    await writeStepContent(tx, step.id, body, new Set());
    return {};
  });

async function ownStep(tx: Db, flowId: string, stepId: string): Promise<void> {
  const [step] = await tx
    .select({ id: discoverySteps.id })
    .from(discoverySteps)
    .where(and(eq(discoverySteps.id, stepId), eq(discoverySteps.flowId, flowId)));
  if (!step) throw notFound();
}

export const replaceStep = (
  w: WriteContext,
  flowId: string,
  version: number,
  stepId: string,
  body: DiscoveryStepBody,
) =>
  mutateFlow(w, flowId, version, 'discovery_step.update', async (tx) => {
    await ownStep(tx, flowId, stepId);
    if (body.type === 'attribute') await assertDiscoveryAttribute(tx, body.attributeId);
    // Options are removed first: the composite FKs pin them to the step's type and attribute.
    const removed = await tx
      .delete(discoveryStepOptions)
      .where(eq(discoveryStepOptions.stepId, stepId))
      .returning({ id: discoveryStepOptions.id });
    await tx.update(discoverySteps).set(stepColumns(body)).where(eq(discoverySteps.id, stepId));
    await writeStepContent(tx, stepId, body, new Set(removed.map((r) => r.id)));
    return {};
  });

export const deleteStep = (w: WriteContext, flowId: string, version: number, stepId: string) =>
  mutateFlow(w, flowId, version, 'discovery_step.delete', async (tx) => {
    await ownStep(tx, flowId, stepId);
    await tx.delete(discoverySteps).where(eq(discoverySteps.id, stepId));
    return {};
  });

export const orderSteps = (
  w: WriteContext,
  flowId: string,
  version: number,
  body: DiscoveryStepOrderBody,
) =>
  mutateFlow(w, flowId, version, 'discovery_step.order', async (tx) => {
    const current = await tx
      .select({ id: discoverySteps.id })
      .from(discoverySteps)
      .where(eq(discoverySteps.flowId, flowId));
    const wanted = new Set(body.ids);
    if (
      wanted.size !== body.ids.length ||
      current.length !== body.ids.length ||
      !current.every((s) => wanted.has(s.id))
    ) {
      throw fieldError(
        '/body/ids',
        'not-a-permutation',
        'The list must contain every step of the flow exactly once.',
        'Bütün addımlar bir dəfə göstərilməlidir.',
      );
    }
    for (const [position, id] of body.ids.entries()) {
      await tx.update(discoverySteps).set({ position }).where(eq(discoverySteps.id, id));
    }
    return {};
  });
