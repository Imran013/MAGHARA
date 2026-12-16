import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  discoveryFlows,
  discoveryStepOptionTranslations,
  discoveryStepOptions,
  discoveryStepTranslations,
  discoverySteps,
  productTranslations,
  products,
} from '@/db/schema';
import {
  DISCOVERY_MIN_RESULTS,
  type DiscoveryResultsQuery,
  type DiscoverySelection,
  type DiscoveryStepType,
  type PublicDiscovery,
  type PublicDiscoveryResults,
} from '@/contracts/discovery';
import type { Locale } from '@/contracts/locales';
import { hydrate, loadImages, validation, type Cond } from '../catalog-public';
import type { Db } from '../context';
import { signCursor, verifyCursor } from '../shared';
import { countMatches, discoveryBase, stepCondition, subtreesFor } from './match';

const SCOPE = 'v1|GET /api/v1/discovery/results';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The active flow with its offered steps (flow order) and public options (option order). */
async function activeFlow(db: Db) {
  const [flow] = await db
    .select({ id: discoveryFlows.id })
    .from(discoveryFlows)
    .where(eq(discoveryFlows.status, 'active'));
  if (!flow) return null;
  const steps = await db
    .select()
    .from(discoverySteps)
    .where(eq(discoverySteps.flowId, flow.id))
    .orderBy(asc(discoverySteps.position), asc(discoverySteps.id));
  const options = steps.length
    ? await db
        .select()
        .from(discoveryStepOptions)
        .where(
          and(
            inArray(
              discoveryStepOptions.stepId,
              steps.map((s) => s.id),
            ),
            eq(discoveryStepOptions.isActive, true),
          ),
        )
        .orderBy(asc(discoveryStepOptions.position), asc(discoveryStepOptions.id))
    : [];
  // Same rule as `/categories` (S2.10): an option whose category is not visible does not exist
  // publicly, and a step left without options is dropped.
  const subtrees = await subtreesFor(db, options);
  const visible = options.filter(
    (o) => o.categoryId === null || subtrees.get(o.categoryId)?.length,
  );
  const offered = new Set(visible.map((o) => o.stepId));
  return { id: flow.id, steps: steps.filter((s) => offered.has(s.id)), options: visible };
}

export async function getPublicDiscovery(db: Db, locale: Locale): Promise<PublicDiscovery> {
  const flow = await activeFlow(db);
  if (!flow) return { flow: null };
  const stepIds = flow.steps.map((s) => s.id);
  const optionIds = flow.options.map((o) => o.id);
  const stepTexts = stepIds.length
    ? await db
        .select()
        .from(discoveryStepTranslations)
        .where(inArray(discoveryStepTranslations.stepId, stepIds))
    : [];
  const labels = optionIds.length
    ? await db
        .select()
        .from(discoveryStepOptionTranslations)
        .where(inArray(discoveryStepOptionTranslations.optionId, optionIds))
    : [];
  const images = await loadImages(
    db,
    flow.options.flatMap((o) => (o.mediaId ? [o.mediaId] : [])),
    locale,
  );
  const pick = <T extends { locale: string }>(rows: readonly T[]): T | undefined =>
    rows.find((r) => r.locale === locale) ?? rows.find((r) => r.locale === 'az');
  return {
    flow: {
      id: flow.id,
      steps: flow.steps.map((s) => {
        const text = pick(stepTexts.filter((t) => t.stepId === s.id));
        return {
          id: s.id,
          type: s.type as DiscoveryStepType,
          selection: s.selection as DiscoverySelection,
          skippable: s.isSkippable,
          title: text?.title ?? '',
          helperText: text?.helperText ?? null,
          options: flow.options
            .filter((o) => o.stepId === s.id)
            .map((o) => ({
              id: o.id,
              label: pick(labels.filter((l) => l.optionId === o.id))?.label ?? '',
              image: o.mediaId ? (images.get(o.mediaId) ?? null) : null,
            })),
        };
      }),
    },
  };
}

const unknownOption = () =>
  validation('/query/option', 'unknown_option', 'Naməlum və ya aktiv olmayan seçim.');

export async function listDiscoveryResults(
  db: Db,
  cursorKey: Uint8Array,
  query: DiscoveryResultsQuery,
): Promise<PublicDiscoveryResults> {
  const { locale } = query;
  const relax = query.relax === 'true';
  const optionIds = [...new Set((query.option ?? []).map((id) => id.toLowerCase()))].sort();

  // ---- chosen options, grouped by step in flow order ----
  const flow = optionIds.length > 0 ? await activeFlow(db) : null;
  const byId = new Map((flow?.options ?? []).map((o) => [o.id, o]));
  const chosen = optionIds.map((id) => {
    const o = byId.get(id);
    if (!o) throw unknownOption();
    return o;
  });
  const subtrees = await subtreesFor(db, chosen);
  const answered = (flow?.steps ?? []).flatMap((step) => {
    const mine = chosen.filter((o) => o.stepId === step.id);
    if (mine.length === 0) return [];
    if (step.selection === 'single' && mine.length > 1) {
      throw validation('/query/option', 'single_select', 'Bu addımda yalnız bir seçim olar.');
    }
    return [{ stepId: step.id, condition: stepCondition(mine, subtrees) }];
  });

  // ---- relaxation: drop answered steps from the last one backwards ----
  const counts = new Map<number, number>();
  const countFirst = async (n: number): Promise<number> => {
    let value = counts.get(n);
    if (value === undefined) {
      value = await countMatches(
        db,
        answered.slice(0, n).map((a) => a.condition),
      );
      counts.set(n, value);
    }
    return value;
  };
  let kept = answered.length;
  while (relax && kept > 0 && (await countFirst(kept)) < DISCOVERY_MIN_RESULTS) kept -= 1;
  const relaxedStepIds = answered.slice(kept).map((a) => a.stepId);

  // ---- page: price ascending; the cursor is bound to the request and the steps actually applied ----
  const scope = `${SCOPE}|${createHash('sha256')
    .update(JSON.stringify([locale, optionIds, relax, relaxedStepIds]))
    .digest('base64url')}`;
  const conditions: Cond[] = [discoveryBase(), ...answered.slice(0, kept).map((a) => a.condition)];
  if (query.cursor !== undefined) {
    const v = verifyCursor(cursorKey, scope, query.cursor);
    const [key, id] = v ?? [];
    if (v?.length !== 2 || !key || !/^\d{1,13}$/.test(key) || !id || !UUID.test(id)) {
      throw validation('/query/cursor', 'invalid_cursor', 'Kursor düzgün deyil.');
    }
    conditions.push(
      sql`(${products.priceFromMinor}, ${products.id}) > (${key}::bigint, ${id}::uuid)`,
    );
  }
  const tl = alias(productTranslations, 'tl');
  const az = alias(productTranslations, 'az');
  const rows = await db
    .select({
      id: products.id,
      kind: products.kind,
      boxEligible: products.boxEligible,
      brandId: products.brandId,
      priceFrom: products.priceFromMinor,
      priceTo: products.priceToMinor,
      slug: sql<string>`COALESCE(${tl.slug}, ${az.slug})`,
      name: sql<string>`COALESCE(${tl.name}, ${az.name})`,
      own: sql<boolean>`${tl.name} IS NOT NULL`,
    })
    .from(products)
    .innerJoin(az, and(eq(az.productId, products.id), eq(az.locale, 'az')))
    .leftJoin(tl, and(eq(tl.productId, products.id), eq(tl.locale, locale)))
    .where(and(...conditions))
    .orderBy(asc(products.priceFromMinor), asc(products.id))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];

  const result: PublicDiscoveryResults = {
    items: await hydrate(db, page, locale),
    nextCursor:
      rows.length > query.limit && last
        ? signCursor(cursorKey, scope, [String(last.priceFrom ?? 0), last.id])
        : null,
    relaxedStepIds,
    appliedFilters: { locale, optionIds, relax },
  };
  if (query.cursor !== undefined) return result;

  const stepCounts: { stepId: string; count: number }[] = [];
  for (const [i, a] of answered.entries()) {
    stepCounts.push({ stepId: a.stepId, count: await countFirst(i + 1) });
  }
  return { ...result, total: await countFirst(kept), stepCounts };
}
