import 'server-only';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import {
  cartLineChildren,
  carts,
  coupons,
  productCategories,
  cartLines,
  giftBoxComponents,
  giftBoxCompositions,
  inventoryItems,
  packagingOptionTranslations,
  packagingOptions,
  productTranslations,
  productVariants,
  products,
  storeSettings,
} from '@/db/schema';
import type { CartIssue, CartLine } from '@/contracts/cart';
import type { Locale } from '@/contracts/locales';
import { evaluateBox } from '@/lib/box-builder/rules';
import { azn } from '../catalog-public';
import {
  evaluatePromotions,
  loadPromotionsForCart,
  type CouponOutcome,
  type PromotionLine,
} from '../promotions';
import type { PricedCart, PricedCartLine } from './priced';
import type { Db } from '../context';

export interface CartLimits {
  readonly maxLines: number;
  readonly maxQuantityPerLine: number;
}

/** `cart.*` settings, clamped to the database ceilings (50 lines, quantity 100). */
export async function cartLimits(db: Db): Promise<CartLimits> {
  const rows = await db
    .select({ key: storeSettings.key, value: storeSettings.value })
    .from(storeSettings)
    .where(inArray(storeSettings.key, ['cart.max_lines', 'cart.max_qty_per_line']));
  const read = (key: string, fallback: number, max: number) => {
    const v = rows.find((r) => r.key === key)?.value;
    return typeof v === 'number' && Number.isInteger(v) && v >= 1 ? Math.min(v, max) : fallback;
  };
  return {
    maxLines: read('cart.max_lines', 50, 50),
    maxQuantityPerLine: read('cart.max_qty_per_line', 20, 100),
  };
}

export interface VariantRow {
  readonly id: string;
  readonly productId: string;
  readonly kind: string;
  readonly sku: string;
  readonly priceMinor: number;
  readonly variantActive: boolean;
  readonly published: boolean;
  readonly soldSeparately: boolean;
  readonly boxEligible: boolean;
  readonly salesEnabled: boolean;
  readonly restricted: boolean;
  /** Sellable units now: variant stock, or the composed availability of a gift box. */
  readonly available: number;
  /** Stock a gift box unit consumes (components and packaging); empty for standard products. */
  readonly parts: readonly StockPart[];
}

export interface StockPart {
  /** Variant or packaging option id. */
  readonly stockId: string;
  readonly perUnit: number;
  /** 0 when the part is not offered, so the box is never sellable through a hidden component. */
  readonly available: number;
}

/**
 * Parts of each gift box product, by the storefront availability rule: active packaging and every
 * component active, on a published product with sales enabled. A box without contents has none.
 */
async function loadBoxParts(
  db: Db,
  productIds: readonly string[],
): Promise<Map<string, StockPart[]>> {
  const out = new Map<string, StockPart[]>();
  if (productIds.length === 0) return out;
  const components = await db
    .select({
      boxId: giftBoxComponents.productId,
      stockId: giftBoxComponents.variantId,
      perUnit: giftBoxComponents.quantity,
      variantStatus: productVariants.status,
      productStatus: products.status,
      salesEnabled: sql<boolean>`EXISTS (SELECT 1 FROM product_age_effective_v a WHERE a.product_id = ${products.id} AND a.sales_enabled)`,
      stock: sql<number | null>`${inventoryItems.available}`,
    })
    .from(giftBoxComponents)
    .innerJoin(productVariants, eq(productVariants.id, giftBoxComponents.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .leftJoin(inventoryItems, eq(inventoryItems.variantId, giftBoxComponents.variantId))
    .where(inArray(giftBoxComponents.productId, [...productIds]));
  const packagings = await db
    .select({
      boxId: giftBoxCompositions.productId,
      stockId: packagingOptions.id,
      status: packagingOptions.status,
      stock: sql<number | null>`${inventoryItems.available}`,
    })
    .from(giftBoxCompositions)
    .innerJoin(packagingOptions, eq(packagingOptions.id, giftBoxCompositions.packagingOptionId))
    .leftJoin(inventoryItems, eq(inventoryItems.packagingOptionId, packagingOptions.id))
    .where(inArray(giftBoxCompositions.productId, [...productIds]));
  for (const p of packagings) {
    const own = components.filter((c) => c.boxId === p.boxId);
    if (own.length === 0) continue;
    out.set(p.boxId, [
      {
        stockId: p.stockId,
        perUnit: 1,
        available: p.status === 'active' ? Math.max(0, p.stock ?? 0) : 0,
      },
      ...own.map((c) => ({
        stockId: c.stockId,
        perUnit: c.perUnit,
        available:
          c.variantStatus === 'active' && c.productStatus === 'published' && c.salesEnabled
            ? Math.max(0, c.stock ?? 0)
            : 0,
      })),
    ]);
  }
  return out;
}

const unitsOf = (parts: readonly StockPart[]): number =>
  parts.length === 0 ? 0 : Math.min(...parts.map((p) => Math.floor(p.available / p.perUnit)));

export async function loadVariants(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, VariantRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: productVariants.id,
      productId: products.id,
      kind: products.kind,
      sku: sql<string>`${productVariants.sku}::text`,
      priceMinor: productVariants.priceMinor,
      variantStatus: productVariants.status,
      productStatus: products.status,
      soldSeparately: products.soldSeparately,
      boxEligible: products.boxEligible,
      salesEnabled: sql<boolean>`EXISTS (SELECT 1 FROM product_age_effective_v a WHERE a.product_id = ${products.id} AND a.sales_enabled)`,
      restricted: sql<boolean>`EXISTS (SELECT 1 FROM product_age_effective_v a WHERE a.product_id = ${products.id} AND a.is_restricted)`,
      stock: sql<number | null>`${inventoryItems.available}`,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .leftJoin(inventoryItems, eq(inventoryItems.variantId, productVariants.id))
    .where(inArray(productVariants.id, [...ids]));
  const boxes = await loadBoxParts(
    db,
    rows.filter((r) => r.kind === 'gift_box').map((r) => r.productId),
  );
  return new Map(
    rows.map(({ variantStatus, productStatus, stock, ...r }) => {
      const parts = boxes.get(r.productId) ?? [];
      return [
        r.id,
        {
          ...r,
          variantActive: variantStatus === 'active',
          published: productStatus === 'published',
          available: r.kind === 'gift_box' ? unitsOf(parts) : Math.max(0, stock ?? 0),
          parts,
        },
      ];
    }),
  );
}

/** May be added to (or kept in) a cart as a line of its own. */
export const sellable = (v: VariantRow): boolean =>
  v.variantActive && v.published && v.salesEnabled && v.soldSeparately;

const pick = <T extends { locale: string }>(rows: readonly T[], locale: Locale): T | undefined =>
  rows.find((r) => r.locale === locale) ?? rows.find((r) => r.locale === 'az');

/** Builder codes that are replaced by the cart's own stock check (demand summed across lines). */
const STOCK_CODES = new Set(['out-of-stock', 'insufficient-stock', 'packaging-out-of-stock']);

function stockIssue(demand: number, available: number, variantId?: string): CartIssue | null {
  return demand <= available ? null : stockShortage(available, variantId);
}

const stockShortage = (available: number, variantId?: string): CartIssue => ({
  code: available < 1 ? 'out-of-stock' : 'insufficient-stock',
  available,
  ...(variantId ? { variantId } : {}),
});

/**
 * The cart as it can be sold right now: every price, stock level and visibility flag is re-read
 * (nothing is stored on the line). `cartId === null` is the empty cart.
 */
export async function loadCartView(
  db: Db,
  cartId: string | null,
  locale: Locale,
  /** Defaults to the wall clock for callers outside the cart module (checkout, MG-209). */
  now: Date = new Date(),
): Promise<PricedCart> {
  return (await loadCartPricing(db, cartId, locale, now)).cart;
}

export interface CartPricing {
  readonly cart: PricedCart;
  readonly couponOutcome: CouponOutcome;
  /** Minimum order of the promotion the cart's coupon unlocks, when that promotion is loaded. */
  readonly couponMinOrderMinor: number | null;
}

export async function loadCartPricing(
  db: Db,
  cartId: string | null,
  locale: Locale,
  now: Date,
): Promise<CartPricing> {
  const limits = await cartLimits(db);
  const lines =
    cartId === null
      ? []
      : await db
          .select()
          .from(cartLines)
          .where(eq(cartLines.cartId, cartId))
          .orderBy(asc(cartLines.position), asc(cartLines.createdAt), asc(cartLines.id));
  if (lines.length === 0) {
    const cart: PricedCart = {
      lines: [],
      subtotal: azn(0),
      itemCount: 0,
      hasIssues: false,
      limits,
      promotion: null,
      discountMinor: 0,
      deliveryDiscountMinor: 0,
      savingsMinor: 0,
      discountedSubtotal: azn(0),
    };
    return { cart, couponOutcome: 'none', couponMinOrderMinor: null };
  }
  const children = await db
    .select()
    .from(cartLineChildren)
    .where(
      inArray(
        cartLineChildren.cartLineId,
        lines.map((l) => l.id),
      ),
    )
    .orderBy(asc(cartLineChildren.id));
  const variants = await loadVariants(db, [
    ...new Set([
      ...lines.flatMap((l) => (l.variantId ? [l.variantId] : [])),
      ...children.map((c) => c.variantId),
    ]),
  ]);
  const packagingIds = lines.flatMap((l) => (l.packagingOptionId ? [l.packagingOptionId] : []));
  const productIds = [...new Set([...variants.values()].map((v) => v.productId))];
  // Sequential on purpose: this also runs on a transaction's single connection.
  const names =
    productIds.length === 0
      ? []
      : await db
          .select({
            productId: productTranslations.productId,
            locale: productTranslations.locale,
            name: productTranslations.name,
            slug: productTranslations.slug,
          })
          .from(productTranslations)
          .where(inArray(productTranslations.productId, productIds));
  const packagings =
    packagingIds.length === 0
      ? []
      : await db
          .select({
            id: packagingOptions.id,
            sku: sql<string>`${packagingOptions.sku}::text`,
            priceMinor: packagingOptions.priceMinor,
            capacitySlots: packagingOptions.capacitySlots,
            status: packagingOptions.status,
            builderVisible: packagingOptions.builderVisible,
            available: sql<number | null>`${inventoryItems.available}`,
          })
          .from(packagingOptions)
          .leftJoin(inventoryItems, eq(inventoryItems.packagingOptionId, packagingOptions.id))
          .where(inArray(packagingOptions.id, packagingIds));
  const packagingNames =
    packagingIds.length === 0
      ? []
      : await db
          .select()
          .from(packagingOptionTranslations)
          .where(inArray(packagingOptionTranslations.packagingOptionId, packagingIds));
  const nameOf = (productId: string) =>
    pick(
      names.filter((n) => n.productId === productId),
      locale,
    );

  // Demand per stock source across the whole cart (a box child and a loose line share stock).
  const demand = new Map<string, number>();
  const want = (key: string, units: number) => demand.set(key, (demand.get(key) ?? 0) + units);
  for (const l of lines) {
    if (l.variantId) {
      const parts = variants.get(l.variantId)?.parts ?? [];
      // A gift box draws on the stock of its parts, shared with loose and custom box lines.
      if (parts.length === 0) want(l.variantId, l.quantity);
      for (const part of parts) want(part.stockId, part.perUnit * l.quantity);
    }
    if (l.packagingOptionId) want(l.packagingOptionId, l.quantity);
    for (const c of children.filter((c) => c.cartLineId === l.id)) {
      want(c.variantId, c.quantity * l.quantity);
    }
  }

  const out: CartLine[] = lines.map((l): CartLine => {
    const issues: CartIssue[] =
      l.quantity > limits.maxQuantityPerLine
        ? [{ code: 'quantity-over-limit', max: limits.maxQuantityPerLine }]
        : [];
    const base = {
      id: l.id,
      variantId: l.variantId,
      packagingId: l.packagingOptionId,
      quantity: l.quantity,
      giftMessage: l.giftMessage,
    };
    if (l.variantId !== null) {
      const v = variants.get(l.variantId);
      const offered = v !== undefined && sellable(v) ? v : undefined;
      if (!offered) issues.push({ code: 'unavailable' });
      else {
        const over = offered.parts.some((p) => (demand.get(p.stockId) ?? 0) > p.available);
        const short =
          offered.kind === 'gift_box'
            ? over || offered.available < l.quantity
              ? stockShortage(offered.available)
              : null
            : stockIssue(demand.get(offered.id) ?? l.quantity, offered.available);
        if (short) issues.push(short);
      }
      const t = offered ? nameOf(offered.productId) : undefined;
      return {
        ...base,
        type: v?.kind === 'gift_box' ? 'gift_box' : 'variant',
        name: t?.name ?? null,
        sku: offered?.sku ?? null,
        slug: t?.slug ?? null,
        unitPrice: offered ? azn(offered.priceMinor) : null,
        lineTotal: offered ? azn(offered.priceMinor * l.quantity) : null,
        ageRestricted: v?.restricted ?? false,
        items: [],
        issues,
      };
    }

    const p = packagings.find((x) => x.id === l.packagingOptionId);
    const own = children.filter((c) => c.cartLineId === l.id);
    const checked = evaluateBox(
      p
        ? {
            priceMinor: p.priceMinor,
            capacitySlots: p.capacitySlots,
            active: p.status === 'active',
            builderVisible: p.builderVisible,
            available: Math.max(0, p.available ?? 0),
          }
        : null,
      own.map((c) => {
        const v = variants.get(c.variantId);
        return {
          variantId: c.variantId,
          quantity: c.quantity,
          variant: v ? { ...v, boxEligible: v.boxEligible && v.kind === 'standard' } : null,
        };
      }),
      l.giftMessage ?? undefined,
    );
    for (const e of checked.errors) {
      if (STOCK_CODES.has(e.code)) continue;
      const index = /^\/items\/(\d+)/.exec(e.path)?.[1];
      const variantId = index === undefined ? undefined : own[Number(index)]?.variantId;
      issues.push({
        code: e.code === 'unpublished' || e.code === 'age-restricted' ? 'unavailable' : e.code,
        ...(variantId ? { variantId } : {}),
      });
    }
    if (p) {
      const short = stockIssue(demand.get(p.id) ?? l.quantity, Math.max(0, p.available ?? 0));
      if (short) issues.push(short);
    }
    let visible = p !== undefined && p.status === 'active' && p.builderVisible;
    const items = own.map((c) => {
      const v = variants.get(c.variantId);
      const offered =
        v !== undefined && v.variantActive && v.published && v.salesEnabled ? v : undefined;
      if (!offered) visible = false;
      else {
        const short = stockIssue(
          demand.get(offered.id) ?? c.quantity,
          offered.available,
          offered.id,
        );
        if (short) issues.push(short);
      }
      return {
        variantId: c.variantId,
        quantity: c.quantity,
        name: offered ? (nameOf(offered.productId)?.name ?? null) : null,
        unitPrice: offered ? azn(offered.priceMinor) : null,
      };
    });
    const unit = checked.priceMinor.total;
    return {
      ...base,
      type: 'custom_box',
      name: p
        ? (pick(
            packagingNames.filter((n) => n.packagingOptionId === p.id),
            locale,
          )?.name ?? null)
        : null,
      sku: p?.sku ?? null,
      slug: null,
      unitPrice: visible ? azn(unit) : null,
      lineTotal: visible ? azn(unit * l.quantity) : null,
      ageRestricted: own.some((c) => variants.get(c.variantId)?.restricted === true),
      items,
      issues,
    };
  });

  const subtotalMinor = out.reduce(
    (sum, l) => sum + (l.issues.length === 0 ? (l.lineTotal?.amountMinor ?? 0) : 0),
    0,
  );

  // Promotion pricing over the sellable lines only (the same set as `subtotal`).
  const [cartRow] = await db
    .select({ customerId: carts.customerId, code: coupons.code })
    .from(carts)
    .leftJoin(coupons, eq(coupons.id, carts.couponId))
    .where(eq(carts.id, cartId!));
  const priceable = out
    .map((l, index) => ({ l, index }))
    .filter(({ l }) => l.issues.length === 0 && l.lineTotal !== null);
  const productOf = (l: CartLine) =>
    (l.variantId ? variants.get(l.variantId)?.productId : undefined) ?? l.packagingId ?? l.id;
  const categoryRows =
    productIds.length === 0
      ? []
      : await db
          .select()
          .from(productCategories)
          .where(inArray(productCategories.productId, productIds));
  const promoLines: PromotionLine[] = priceable.map(({ l }) => ({
    productId: productOf(l),
    categoryIds: categoryRows.filter((c) => c.productId === productOf(l)).map((c) => c.categoryId),
    unitPriceMinor: l.unitPrice?.amountMinor ?? 0,
    quantity: l.quantity,
  }));
  const promotions = await loadPromotionsForCart(db, {
    now,
    code: cartRow?.code ?? null,
    customerId: cartRow?.customerId ?? null,
  });
  // The delivery fee is only known at checkout (needs address and method). A 1-qepik probe keeps
  // free-delivery promotions applicable in the cart; the amount shown is 0 and placement
  // (checkout/promotion.ts) prices the real fee.
  const result = evaluatePromotions({
    lines: promoLines,
    deliveryMinor: 1,
    now,
    promotions,
    ...(cartRow?.code ? { enteredCoupon: cartRow.code } : {}),
  });
  const share = new Map(priceable.map(({ index }, i) => [index, result.lineDiscountMinor[i] ?? 0]));
  const priced: PricedCartLine[] = out.map((l, index) => {
    const discountMinor = share.get(index) ?? 0;
    return {
      ...l,
      discountMinor,
      discountedTotalMinor: l.lineTotal ? l.lineTotal.amountMinor - discountMinor : null,
      savingsMinor: discountMinor,
    };
  });

  const cart: PricedCart = {
    lines: priced,
    subtotal: azn(subtotalMinor),
    itemCount: out.reduce((sum, l) => sum + l.quantity, 0),
    hasIssues: out.some((l) => l.issues.length > 0),
    limits,
    promotion: result.applied
      ? {
          name: result.applied.nameSnapshot,
          code: result.applied.codeSnapshot,
          source: result.applied.source,
        }
      : null,
    discountMinor: result.orderDiscountMinor,
    deliveryDiscountMinor: 0,
    savingsMinor: result.orderDiscountMinor,
    discountedSubtotal: azn(subtotalMinor - result.orderDiscountMinor),
  };
  return {
    cart,
    couponOutcome: result.couponOutcome,
    couponMinOrderMinor: promotions.find((p) => p.coupons.length > 0)?.minOrderMinor ?? null,
  };
}
