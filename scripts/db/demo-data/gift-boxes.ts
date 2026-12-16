import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from '../../../src/db/driver';
import {
  inventoryItems,
  inventoryMovements,
  packagingOptions,
  productVariants,
  products,
} from '../../../src/db/schema';
import { createGiftBox, getGiftBox, transitionGiftBox } from '../../../src/lib/giftboxes/service';
import { createPackaging } from '../../../src/lib/packaging/service';
import type { StaffPrincipal } from '../../../src/server/context';
import { adjustInventory } from '../../../src/server/inventory';
import type { AuthRequest } from '../../../src/server/staff';

interface DemoPackaging {
  readonly sku: string;
  readonly slots: number;
  /** qepik */
  readonly price: number;
  readonly stock: number;
  readonly az: string;
  readonly en: string;
}

export const DEMO_PACKAGING: readonly DemoPackaging[] = [
  {
    sku: 'DEMO-PACK-S',
    slots: 3,
    price: 700,
    stock: 40,
    az: 'Kiçik kraft qutu',
    en: 'Small kraft box',
  },
  {
    sku: 'DEMO-PACK-M',
    slots: 6,
    price: 1200,
    stock: 30,
    az: 'Orta qara qutu',
    en: 'Medium black box',
  },
  {
    sku: 'DEMO-PACK-L',
    slots: 9,
    price: 2500,
    stock: 20,
    az: 'Böyük taxta qutu',
    en: 'Large wooden box',
  },
];

interface DemoBox {
  readonly sku: string;
  readonly packaging: string;
  readonly price: number;
  readonly az: string;
  readonly en: string;
  /** Variant SKUs of the demo catalog, one of each. */
  readonly components: readonly string[];
}

export const DEMO_GIFT_BOXES: readonly DemoBox[] = [
  {
    sku: 'DEMO-BOX-OFFICE',
    packaging: 'DEMO-PACK-M',
    price: 19900,
    az: 'İş adamı dəsti',
    en: 'Office gentleman set',
    components: ['DEMO-PEN-FOUNTAIN-1', 'DEMO-NOTE-LEATHER-1', 'DEMO-WALLET-CARD-1'],
  },
  {
    sku: 'DEMO-BOX-SHAVE',
    packaging: 'DEMO-PACK-S',
    price: 17500,
    az: 'Təraş ritualı',
    en: 'Shaving ritual',
    components: ['DEMO-AFTER-SET-1', 'DEMO-AFTER-BALM-1', 'DEMO-AFTER-LOTION-1'],
  },
  {
    sku: 'DEMO-BOX-TRAVEL',
    packaging: 'DEMO-PACK-L',
    price: 21900,
    az: 'Səyahətçi qutusu',
    en: 'Traveller box',
    components: [
      'DEMO-TRAVEL-KIT-1',
      'DEMO-THERMOS-STEEL-1',
      'DEMO-WALLET-TRAVEL-1',
      'DEMO-THERMOS-MUG-1',
    ],
  },
  {
    sku: 'DEMO-BOX-LEATHER',
    packaging: 'DEMO-PACK-M',
    price: 16500,
    az: 'Dəri klassikası',
    en: 'Leather classics',
    components: ['DEMO-WALLET-SLIM-1', 'DEMO-BELT-CLASSIC-1', 'DEMO-WATCH-STRAP-1'],
  },
  {
    sku: 'DEMO-BOX-EVENING',
    packaging: 'DEMO-PACK-S',
    price: 23500,
    az: 'Axşam görüşü',
    en: 'Evening out',
    components: ['DEMO-PERF-OUD-1', 'DEMO-TIE-SILK-1', 'DEMO-TIE-CUFFLINKS-1'],
  },
  {
    sku: 'DEMO-BOX-TIME',
    packaging: 'DEMO-PACK-M',
    price: 25900,
    az: 'Vaxt ustası',
    en: 'Master of time',
    components: ['DEMO-WATCH-CLASSIC-1', 'DEMO-WATCH-STRAP-2', 'DEMO-SUN-AVIATOR-1'],
  },
];

export interface GiftSeedContext {
  readonly db: Db;
  readonly req: AuthRequest;
  readonly actor: StaffPrincipal;
  /** Uploads one demo placeholder image and returns its media id (in a list). */
  readonly images: (key: string, az: string, en: string) => Promise<string[]>;
  readonly log: (line: string) => void;
}

const gate = { requirePublish: () => undefined, requireStepUp: () => undefined };

/** Demo packaging options and published gift boxes. Existing rows (by SKU) are left as they are. */
export async function seedDemoGiftBoxes(
  ctx: GiftSeedContext,
): Promise<{ packagingCreated: number; giftBoxesCreated: number }> {
  const { db, req, actor } = ctx;
  const result = { packagingCreated: 0, giftBoxesCreated: 0 };
  const packagingId = new Map<string, string>();

  for (const [position, spec] of DEMO_PACKAGING.entries()) {
    let [hit] = await db
      .select({ id: packagingOptions.id })
      .from(packagingOptions)
      .where(eq(packagingOptions.sku, spec.sku));
    if (!hit) {
      const mediaIds = await ctx.images(spec.sku, spec.az, spec.en);
      hit = await createPackaging(db, req, actor, {
        sku: spec.sku,
        capacitySlots: spec.slots,
        priceMinor: spec.price,
        status: 'active',
        builderVisible: true,
        position,
        primaryMediaId: mediaIds[0] ?? null,
        mediaIds,
        translations: {
          az: { name: spec.az, description: `${spec.az}, ${spec.slots} yerlik.` },
          en: { name: spec.en, description: `${spec.en} with ${spec.slots} slots.` },
        },
      });
      await db
        .update(packagingOptions)
        .set({ isDemo: true })
        .where(eq(packagingOptions.id, hit.id));
      result.packagingCreated += 1;
    }
    packagingId.set(spec.sku, hit.id);
    // Stock once: a row with any movement (including a sold-out one) is not topped up.
    const [item] = await db
      .select({ id: inventoryItems.id, movement: inventoryMovements.id })
      .from(inventoryItems)
      .leftJoin(inventoryMovements, eq(inventoryMovements.inventoryItemId, inventoryItems.id))
      .where(eq(inventoryItems.packagingOptionId, hit.id))
      .limit(1);
    if (item && item.movement === null) {
      await adjustInventory(db, req, actor, item.id, {
        body: { delta: spec.stock, reason: 'demo seed stock' },
        idempotencyKey: randomUUID(),
      });
    }
  }

  const variantBySku = async (sku: string) => {
    const [row] = await db
      .select({
        id: productVariants.id,
        productId: productVariants.productId,
        categoryId: products.primaryCategoryId,
      })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(eq(productVariants.sku, sku));
    return row;
  };

  for (const box of DEMO_GIFT_BOXES) {
    let id = (await variantBySku(box.sku))?.productId;
    if (!id) {
      const components = [];
      let categoryId: string | null = null;
      for (const sku of box.components) {
        const variant = await variantBySku(sku);
        if (!variant) throw new Error(`demo gift box references unknown variant ${sku}`);
        categoryId ??= variant.categoryId;
        components.push({ variantId: variant.id, quantity: 1 });
      }
      const packaging = packagingId.get(box.packaging);
      if (!packaging || !categoryId) throw new Error(`demo gift box ${box.sku} is incomplete`);
      id = await createGiftBox(db, req, actor, gate, {
        sku: box.sku,
        priceMinor: box.price,
        packagingOptionId: packaging,
        components,
        translations: {
          az: { name: box.az, description: `${box.az}. Kişilər üçün hazır hədiyyə qutusu.` },
          en: { name: box.en, description: `${box.en}. A ready-made gift box for men.` },
        },
        categoryIds: [categoryId],
        primaryCategoryId: categoryId,
        media: await ctx.images(box.sku, box.az, box.en),
      });
      await db.update(products).set({ isDemo: true }).where(eq(products.id, id));
      await db
        .update(productVariants)
        .set({ isDemo: true })
        .where(eq(productVariants.productId, id));
      result.giftBoxesCreated += 1;
      ctx.log(`created ${box.sku}`);
    }
    // Also finishes a run that stopped between create and publish.
    const current = await getGiftBox(db, id);
    if (current?.status === 'draft') {
      await transitionGiftBox(db, req, actor, id, current.version, 'publish');
    }
  }
  return result;
}
