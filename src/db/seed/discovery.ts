import { and, eq } from 'drizzle-orm';
import type { Db } from '../driver';
import {
  categories,
  categoryTranslations,
  discoveryFlows,
  discoveryStepOptionTranslations,
  discoveryStepOptions,
  discoveryStepTranslations,
  discoverySteps,
} from '../schema';
import type { SeedModule } from './index';

/** [az label, en label, az name of a demo category] or [az, en, min, max] in qepik. */
type CategoryOption = readonly [string, string, string];
type PriceOption = readonly [string, string, number | null, number | null];
type DemoStep =
  | { az: string; en: string; multi?: boolean; categories: readonly CategoryOption[] }
  | { az: string; en: string; prices: readonly PriceOption[] };

const STEPS: readonly DemoStep[] = [
  {
    az: 'Kimə hədiyyə alırsınız?',
    en: 'Who is the gift for?',
    categories: [
      ['Həyat yoldaşı və ya sevgili', 'Partner', 'Parfümeriya'],
      ['Ata', 'Father', 'Saatlar'],
      ['Dost', 'Friend', 'Aksesuarlar'],
      ['Həmkar', 'Colleague', 'Yazı ləvazimatları'],
    ],
  },
  {
    az: 'Hansı münasibətlə?',
    en: 'What is the occasion?',
    categories: [
      ['Ad günü', 'Birthday', 'Aksesuarlar'],
      ['Yubiley', 'Anniversary', 'Saatlar'],
      ['Yeni il', 'New year', 'Ev və səfər'],
      ['Yeni iş', 'New job', 'Çanta və pulqabı'],
    ],
  },
  {
    az: 'Nəyə maraq göstərir?',
    en: 'What is he into?',
    multi: true,
    categories: [
      ['Saatlar', 'Watches', 'Saatlar'],
      ['Ətirlər', 'Fragrance', 'Parfümeriya'],
      ['Yazı', 'Writing', 'Yazı ləvazimatları'],
      ['Səyahət', 'Travel', 'Ev və səfər'],
    ],
  },
  {
    az: 'Büdcəniz nə qədərdir?',
    en: 'What is your budget?',
    prices: [
      ['50 ₼-dək', 'Up to 50 AZN', null, 5000],
      ['50-100 ₼', '50-100 AZN', 5001, 10000],
      ['100-200 ₼', '100-200 AZN', 10001, 20000],
      ['200 ₼-dən yuxarı', 'Over 200 AZN', 20001, null],
    ],
  },
];

/**
 * Demo discovery flow (Q-09). Needs the demo catalog (`npm run db:seed:demo`); without it nothing
 * is written. Idempotent: an existing demo flow is left alone. It is activated only when no other
 * flow is active.
 */
async function run(db: Db): Promise<void> {
  const [existing] = await db
    .select({ id: discoveryFlows.id })
    .from(discoveryFlows)
    .where(eq(discoveryFlows.isDemo, true));
  if (existing) return;

  const demoCategories = await db
    .select({ id: categories.id, name: categoryTranslations.name })
    .from(categories)
    .innerJoin(
      categoryTranslations,
      and(
        eq(categoryTranslations.categoryId, categories.id),
        eq(categoryTranslations.locale, 'az'),
      ),
    )
    .where(and(eq(categories.isDemo, true), eq(categories.status, 'published')));
  const categoryId = new Map(demoCategories.map((c) => [c.name, c.id]));
  const complete = STEPS.every(
    (s) => !('categories' in s) || s.categories.every(([, , name]) => categoryId.has(name)),
  );
  if (!complete) return;

  const [active] = await db
    .select({ id: discoveryFlows.id })
    .from(discoveryFlows)
    .where(eq(discoveryFlows.status, 'active'));
  const [flow] = await db
    .insert(discoveryFlows)
    .values({ name: '[DEMO] Hədiyyə tap', status: active ? 'draft' : 'active', isDemo: true })
    .returning({ id: discoveryFlows.id });
  if (!flow) throw new Error('demo flow insert returned no row');

  for (const [position, step] of STEPS.entries()) {
    const type = 'prices' in step ? 'price_band' : 'category_set';
    const [row] = await db
      .insert(discoverySteps)
      .values({
        flowId: flow.id,
        position,
        type,
        selection: 'multi' in step && step.multi ? 'multi' : 'single',
      })
      .returning({ id: discoverySteps.id });
    if (!row) throw new Error('demo step insert returned no row');
    await db.insert(discoveryStepTranslations).values([
      { stepId: row.id, locale: 'az', title: `[DEMO] ${step.az}` },
      { stepId: row.id, locale: 'en', title: `[DEMO] ${step.en}` },
    ]);
    const options =
      'prices' in step
        ? step.prices.map(([az, en, minMinor, maxMinor]) => ({
            az,
            en,
            target: { minMinor, maxMinor },
          }))
        : step.categories.map(([az, en, name]) => ({
            az,
            en,
            target: { categoryId: categoryId.get(name) as string },
          }));
    for (const [optionPosition, o] of options.entries()) {
      const [option] = await db
        .insert(discoveryStepOptions)
        .values({ stepId: row.id, stepType: type, position: optionPosition, ...o.target })
        .returning({ id: discoveryStepOptions.id });
      if (!option) throw new Error('demo option insert returned no row');
      await db.insert(discoveryStepOptionTranslations).values([
        { optionId: option.id, locale: 'az', label: o.az },
        { optionId: option.id, locale: 'en', label: o.en },
      ]);
    }
  }
}

export const discoverySeed: SeedModule = { name: 'discovery', run };
