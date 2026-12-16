import { createHash, randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import sharp from 'sharp';
import type { Db } from '../../../src/db/driver';
import {
  attributes,
  brands,
  categories,
  categoryTranslations,
  mediaAssets,
  productTranslations,
  productVariants,
  products,
  staffRoles,
  staffUsers,
} from '../../../src/db/schema';
import { identitySeed } from '../../../src/db/seed/identity';
import {
  createAttribute,
  createBrand,
  createCategory,
  createOption,
  createProduct,
  createVariant,
  getProduct,
  listAttributes,
  listBrands,
  transitionProduct,
} from '../../../src/server/catalog';
import { adjustInventory } from '../../../src/server/inventory';
import { MediaStore, uploadMedia } from '../../../src/server/media';
import { slugifyAz } from '../../../src/server/shared';
import type { StaffPrincipal } from '../../../src/server/context';
import type { AuthRequest } from '../../../src/server/staff';
import { seedDemoGiftBoxes } from './gift-boxes';
import { AXES, BRANDS, CATEGORIES, PRODUCTS, type AxisKey, type DemoProduct } from './catalog';

export class DemoSeedRefusedError extends Error {}

/** Demo content is local-only: refuse anything that is not a known non-production environment. */
export function assertDemoSeedAllowed(env: { appEnv: string; nodeEnv?: string | undefined }): void {
  if (env.nodeEnv === 'production' || env.appEnv === 'production') {
    throw new DemoSeedRefusedError('Refusing to seed demo data in production.');
  }
  if (!['development', 'test'].includes(env.appEnv)) {
    throw new DemoSeedRefusedError('Demo seed runs only with APP_ENV=development or test.');
  }
}

export interface DemoSeedResult {
  categories: number;
  brands: number;
  productsCreated: number;
  productsExisting: number;
  packagingCreated: number;
  giftBoxesCreated: number;
}

const DEMO_EMAIL = 'demo-seed@maghara.invalid';
const gate = { requirePublish: () => undefined, requireStepUp: () => undefined };

async function demoActor(db: Db): Promise<StaffPrincipal> {
  await identitySeed.run(db);
  const [owner] = await db
    .select({ id: staffRoles.id, name: staffRoles.name })
    .from(staffRoles)
    .where(eq(staffRoles.isOwner, true));
  if (!owner) throw new Error('Owner role missing');
  // Invited accounts have no password and cannot sign in; the row only exists for FKs and audit.
  await db
    .insert(staffUsers)
    .values({
      email: DEMO_EMAIL,
      fullName: 'Demo seed',
      roleId: owner.id,
      status: 'invited',
      isDemo: true,
    })
    .onConflictDoNothing();
  const [user] = await db.select().from(staffUsers).where(eq(staffUsers.email, DEMO_EMAIL));
  if (!user) throw new Error('demo staff row missing');
  const far = new Date(Date.now() + 3_600_000);
  return {
    userId: user.id,
    sessionId: randomUUID(),
    email: DEMO_EMAIL,
    fullName: user.fullName,
    role: { id: owner.id, name: owner.name, isOwner: true },
    permissions: new Set([
      'catalog.read',
      'catalog.write',
      'catalog.publish',
      'inventory.read',
      'inventory.adjust',
      'media.write',
    ]),
    twoFactorVerifiedAt: null,
    expiresAt: far,
    absoluteExpiresAt: far,
    totpEnabled: false,
  };
}

const hueOf = (s: string) => createHash('sha256').update(s).digest().readUInt16BE(0) % 360;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Solid-gradient JPEG with the product name; no external assets. */
async function placeholder(label: string, index: number): Promise<Uint8Array> {
  const h = (hueOf(label) + index * 28) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},35%,82%)"/><stop offset="1" stop-color="hsl(${(h + 30) % 360},40%,58%)"/></linearGradient></defs><rect width="1200" height="1200" fill="url(#g)"/><text x="600" y="610" font-size="64" text-anchor="middle" fill="hsl(${h},40%,18%)" font-family="sans-serif">${esc(label.slice(0, 28))}</text><text x="600" y="690" font-size="40" text-anchor="middle" fill="hsl(${h},40%,24%)" font-family="sans-serif">${index + 1}</text></svg>`;
  return new Uint8Array(await sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer());
}

export async function seedDemoCatalog(
  db: Db,
  options: { mediaRoot: string; log?: (line: string) => void },
): Promise<DemoSeedResult> {
  const log = options.log ?? (() => undefined);
  const actor = await demoActor(db);
  const req: AuthRequest = { now: new Date(), requestId: 'demo-seed' };
  const store = new MediaStore(options.mediaRoot);
  const result: DemoSeedResult = {
    categories: 0,
    brands: 0,
    productsCreated: 0,
    productsExisting: 0,
    packagingCreated: 0,
    giftBoxesCreated: 0,
  };

  // Categories (upsert by az slug).
  const catId = new Map<string, string>();
  const ensureCategory = async (az: string, en: string | undefined, parentId: string | null) => {
    const slug = slugifyAz(az);
    const [hit] = await db
      .select({ id: categoryTranslations.categoryId })
      .from(categoryTranslations)
      .where(and(eq(categoryTranslations.locale, 'az'), eq(categoryTranslations.slug, slug)));
    if (hit) return hit.id;
    const dto = await createCategory(
      db,
      req,
      actor,
      {
        status: 'published',
        ...(parentId ? { parentId } : {}),
        translations: { az: { name: az }, ...(en ? { en: { name: en } } : {}) },
      },
      gate,
    );
    await db.update(categories).set({ isDemo: true }).where(eq(categories.id, dto.id));
    result.categories += 1;
    return dto.id;
  };
  for (const c of CATEGORIES) {
    const rootId = await ensureCategory(c.az, c.en, null);
    catId.set(c.az, rootId);
    for (const child of c.children)
      catId.set(child.az, await ensureCategory(child.az, child.en, rootId));
  }

  // Brands (upsert by slug).
  const existingBrands = await listBrands(db);
  const brandId = new Map(existingBrands.map((b) => [b.slug, b.id]));
  for (const name of BRANDS) {
    const slug = slugifyAz(name);
    if (!brandId.has(slug)) {
      const dto = await createBrand(db, req, actor, { name, slug });
      await db.update(brands).set({ isDemo: true }).where(eq(brands.id, dto.id));
      brandId.set(slug, dto.id);
      result.brands += 1;
    }
  }

  // Variant axis attributes and options (upsert by code / option code).
  const axisIds = new Map<AxisKey, { id: string; options: Map<string, string> }>();
  let attrList = await listAttributes(db);
  for (const key of Object.keys(AXES) as AxisKey[]) {
    const spec = AXES[key];
    const code = `demo_${key}`;
    let attr = attrList.find((a) => a.code === code);
    if (!attr) {
      attr = await createAttribute(db, req, actor, {
        code,
        type: 'single_select',
        isFilterable: true,
        isVariantAxis: true,
        translations: { az: { name: spec.name }, en: { name: spec.en } },
      });
      await db.update(attributes).set({ isDemo: true }).where(eq(attributes.id, attr.id));
    }
    for (const o of spec.options) {
      if (attr.options.some((x) => x.code === o.code)) continue;
      const cur = (await listAttributes(db)).find((a) => a.id === attr?.id);
      if (!cur) throw new Error('axis attribute vanished');
      const out = await createOption(db, req, actor, cur.id, cur.version, {
        code: o.code,
        translations: { az: { label: o.az }, en: { label: o.en } },
      });
      attr = out.attribute;
    }
    attrList = await listAttributes(db);
    const fresh = attrList.find((a) => a.id === attr?.id);
    axisIds.set(key, {
      id: attr.id,
      options: new Map((fresh?.options ?? []).map((o) => [o.code, o.id])),
    });
  }

  const productByAzSlug = async (slug: string) => {
    const [row] = await db
      .select({ id: productTranslations.productId })
      .from(productTranslations)
      .where(and(eq(productTranslations.locale, 'az'), eq(productTranslations.slug, slug)));
    return row?.id;
  };
  const currentVersion = async (id: string) => {
    const [row] = await db
      .select({ version: products.version })
      .from(products)
      .where(eq(products.id, id));
    if (!row) throw new Error('product vanished');
    return row.version;
  };

  const makeImages = async (
    p: Pick<DemoProduct, 'key' | 'az' | 'en'>,
    count = 1 + (hueOf(p.key) % 3),
  ): Promise<string[]> => {
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const dto = await uploadMedia(db, store, req, actor, {
        bytes: await placeholder(p.az, i),
        fields: {
          altAz: `${p.az} - şəkil ${i + 1}`,
          ...(p.en ? { altEn: `${p.en} - image ${i + 1}` } : {}),
        },
      });
      ids.push(dto.id);
    }
    await db.update(mediaAssets).set({ isDemo: true }).where(inArray(mediaAssets.id, ids));
    return ids;
  };

  for (const p of PRODUCTS) {
    const slug = slugifyAz(p.az);
    let id = await productByAzSlug(slug);
    const existed = id !== undefined;
    if (!id) {
      const cat = catId.get(p.cat);
      const brand = brandId.get(slugifyAz(p.brand));
      if (!cat || !brand)
        throw new Error(`demo data references unknown category/brand for ${p.key}`);
      id = await createProduct(db, req, actor, {
        translations: {
          az: { name: p.az, slug, description: `${p.az}. Kişilər üçün hədiyyə seçimi.` },
          ...(p.en ? { en: { name: p.en, description: `${p.en}. A gift choice for men.` } } : {}),
        },
        brandId: brand,
        categoryIds: [cat],
        primaryCategoryId: cat,
        media: await makeImages(p),
        featured: p.featured ?? false,
      });
      await db.update(products).set({ isDemo: true }).where(eq(products.id, id));
    }
    // Variants by SKU; stock only for variants created in this run.
    const specs = p.variants ?? [{ option: '', stock: p.stock ?? 0, price: p.price }];
    const have = new Set(
      (
        await db
          .select({ sku: productVariants.sku })
          .from(productVariants)
          .where(eq(productVariants.productId, id))
      ).map((r) => String(r.sku).toLowerCase()),
    );
    for (const [i, spec] of specs.entries()) {
      const sku = `DEMO-${p.key}-${i + 1}`.toUpperCase().slice(0, 40);
      if (have.has(sku.toLowerCase())) continue;
      const axis = p.axis ? axisIds.get(p.axis) : undefined;
      const optionId = axis?.options.get(spec.option);
      const price = spec.price ?? p.price;
      const body = {
        sku,
        priceMinor: price,
        ...(p.compareAt && p.compareAt > price ? { compareAtMinor: p.compareAt } : {}),
        position: i,
        ...(axis && optionId ? { axisValues: { [axis.id]: optionId } } : {}),
      };
      const dto = await (async () => {
        await createVariant(db, req, actor, id, await currentVersion(id), body);
        return getProduct(db, id);
      })();
      const variant = dto?.variants.find((x) => x.sku === sku);
      if (!variant) throw new Error(`variant ${sku} missing after create`);
      await db
        .update(productVariants)
        .set({ isDemo: true })
        .where(eq(productVariants.id, variant.id));
      if (spec.stock > 0 && variant.inventory) {
        await adjustInventory(db, req, actor, variant.inventory.itemId, {
          body: { delta: spec.stock, reason: 'demo seed stock' },
          idempotencyKey: randomUUID(),
        });
      }
    }
    const [row] = await db
      .select({ status: products.status, version: products.version })
      .from(products)
      .where(eq(products.id, id));
    if (row && row.status !== 'published')
      await transitionProduct(db, req, actor, id, row.version, 'publish');
    // The box builder only offers box-eligible products; also fixes already-seeded databases.
    await db.update(products).set({ boxEligible: true }).where(eq(products.id, id));
    if (existed) result.productsExisting += 1;
    else result.productsCreated += 1;
    log(`${existed ? 'kept' : 'created'} ${p.key}`);
  }
  const gifts = await seedDemoGiftBoxes({
    db,
    req,
    actor,
    images: (key, az, en) => makeImages({ key, az, en }, 1),
    log,
  });
  return { ...result, ...gifts };
}
