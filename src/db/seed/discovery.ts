import { and, eq } from 'drizzle-orm';
import type { Db } from '../driver';
import {
  attributeOptionTranslations,
  attributeOptions,
  attributeTranslations,
  attributes,
  categories,
  categoryTranslations,
  discoveryFlows,
  discoveryStepOptionTranslations,
  discoveryStepOptions,
  discoveryStepTranslations,
  discoverySteps,
  productAttributeValues,
  productCategories,
  products,
} from '../schema';
import type { SeedModule } from './index';

/** [code, az label, en label, demo root category whose products do not get the tag] */
type TagOption = readonly [string, string, string, string | null];
/** [az label, en label, az name of a demo root category] */
type CategoryOption = readonly [string, string, string];
/** [az label, en label, min, max] in qepik. */
type PriceOption = readonly [string, string, number | null, number | null];
type DemoStep = { az: string; en: string } & (
  | { attribute: { code: string; az: string; en: string }; tags: readonly TagOption[] }
  | { categories: readonly CategoryOption[] }
  | { prices: readonly PriceOption[] }
);

// Steps are ANDed, so the demo answers are broad: recipient and occasion are tags that most demo
// products carry (they never exclude an interest category), and the budget has only two bands.
const STEPS: readonly DemoStep[] = [
  {
    az: 'Kimə hədiyyə alırsınız?',
    en: 'Who is the gift for?',
    attribute: { code: 'demo_recipient', az: '[DEMO] Kimə', en: '[DEMO] Recipient' },
    tags: [
      ['partner', 'Həyat yoldaşı və ya sevgili', 'Partner', 'Yazı ləvazimatları'],
      ['father', 'Ata', 'Father', 'Ev və səfər'],
      ['friend', 'Dost', 'Friend', null],
      ['colleague', 'Həmkar', 'Colleague', 'Ev və səfər'],
    ],
  },
  {
    az: 'Hansı münasibətlə?',
    en: 'What is the occasion?',
    attribute: { code: 'demo_occasion', az: '[DEMO] Münasibət', en: '[DEMO] Occasion' },
    tags: [
      ['birthday', 'Ad günü', 'Birthday', null],
      ['anniversary', 'Yubiley', 'Anniversary', 'Yazı ləvazimatları'],
      ['new-year', 'Yeni il', 'New year', null],
      ['new-job', 'Yeni iş', 'New job', 'Ev və səfər'],
    ],
  },
  {
    az: 'Nəyə maraq göstərir?',
    en: 'What is he into?',
    categories: [
      ['Çanta və pulqabı', 'Bags and wallets', 'Çanta və pulqabı'],
      ['Ətirlər', 'Fragrance', 'Parfümeriya'],
      ['Aksesuarlar', 'Accessories', 'Aksesuarlar'],
      ['Saatlar', 'Watches', 'Saatlar'],
    ],
  },
  {
    az: 'Büdcəniz nə qədərdir?',
    en: 'What is your budget?',
    prices: [
      ['100 ₼-dək', 'Up to 100 AZN', null, 10000],
      ['100 ₼-dən yuxarı', 'Over 100 AZN', 10001, null],
    ],
  },
];

/** Creates (or reuses) a demo tag attribute and tags the demo products. Returns its ids. */
async function seedTags(
  db: Db,
  spec: { code: string; az: string; en: string },
  tags: readonly TagOption[],
  items: readonly { productId: string; root: string }[],
) {
  await db
    .insert(attributes)
    .values({ code: spec.code, type: 'multi_select', isDiscovery: true, isDemo: true })
    .onConflictDoNothing();
  const [attribute] = await db
    .select({ id: attributes.id })
    .from(attributes)
    .where(eq(attributes.code, spec.code));
  if (!attribute) throw new Error('demo attribute missing');
  await db
    .insert(attributeTranslations)
    .values([
      { attributeId: attribute.id, locale: 'az', name: spec.az },
      { attributeId: attribute.id, locale: 'en', name: spec.en },
    ])
    .onConflictDoNothing();

  const optionIds: string[] = [];
  for (const [position, [code, az, en, without]] of tags.entries()) {
    await db
      .insert(attributeOptions)
      .values({ attributeId: attribute.id, code, position })
      .onConflictDoNothing();
    const [option] = await db
      .select({ id: attributeOptions.id })
      .from(attributeOptions)
      .where(and(eq(attributeOptions.attributeId, attribute.id), eq(attributeOptions.code, code)));
    if (!option) throw new Error('demo attribute option missing');
    optionIds.push(option.id);
    await db
      .insert(attributeOptionTranslations)
      .values([
        { optionId: option.id, locale: 'az', label: az },
        { optionId: option.id, locale: 'en', label: en },
      ])
      .onConflictDoNothing();
    const tagged = items.filter((p) => p.root !== without);
    if (tagged.length === 0) continue;
    await db
      .insert(productAttributeValues)
      .values(
        tagged.map((p) => ({
          productId: p.productId,
          attributeId: attribute.id,
          attributeType: 'multi_select',
          attributeIsVariantAxis: false,
          optionId: option.id,
        })),
      )
      .onConflictDoNothing();
  }
  return { attributeId: attribute.id, optionIds };
}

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

  // Every demo product with the az name of its root category.
  const rootName = new Map(demoCategories.map((c) => [c.id, c.name]));
  const placed = await db
    .select({ productId: products.id, id: categories.id, parentId: categories.parentId })
    .from(products)
    .innerJoin(productCategories, eq(productCategories.productId, products.id))
    .innerJoin(categories, eq(categories.id, productCategories.categoryId))
    .where(eq(products.isDemo, true));
  const items = placed.map((p) => ({
    productId: p.productId,
    root: rootName.get(p.parentId ?? p.id) ?? '',
  }));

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
    const tags = 'tags' in step ? await seedTags(db, step.attribute, step.tags, items) : undefined;
    const type = tags ? 'attribute' : 'prices' in step ? 'price_band' : 'category_set';
    const [row] = await db
      .insert(discoverySteps)
      .values({
        flowId: flow.id,
        position,
        type,
        attributeId: tags?.attributeId ?? null,
        selection: type === 'category_set' ? 'multi' : 'single',
      })
      .returning({ id: discoverySteps.id });
    if (!row) throw new Error('demo step insert returned no row');
    await db.insert(discoveryStepTranslations).values([
      { stepId: row.id, locale: 'az', title: `[DEMO] ${step.az}` },
      { stepId: row.id, locale: 'en', title: `[DEMO] ${step.en}` },
    ]);
    const options =
      'tags' in step
        ? step.tags.map(([, az, en], i) => ({
            az,
            en,
            target: {
              stepAttributeId: tags?.attributeId,
              attributeOptionId: tags?.optionIds[i],
            },
          }))
        : 'prices' in step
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
