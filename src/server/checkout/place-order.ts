import 'server-only';
import { and, asc, count, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  carts,
  deliveryZoneTranslations,
  inventoryItems,
  inventoryMovements,
  numberSequences,
  orderAddresses,
  orderLineChildren,
  orderLines,
  orders,
  shipments,
  stockReservations,
  storeSettings,
} from '@/db/schema';
import type { Cart, CartLine } from '@/contracts/cart';
import { AGE_ATTESTATION_VERSION, type CheckoutOrderBody } from '@/contracts/checkout';
import type { DeliveryQuoteMethod } from '@/contracts/delivery';
import { loadCartView, loadVariants, type CartActor, type VariantRow } from '../cart';
import { azn } from '../catalog-public';
import type { Db } from '../context';
import { quoteMethods, zoneOf } from '../delivery';
import { DomainProblem } from '../http';
import { runIdempotent } from '../idempotency';
import { recordStatusEvent } from '../orders';
import { insertPayment, type PaymentRuntime } from '../payments';
import { reserveRedemption } from '../promotions';
import { priceOrderPromotions } from './promotion';
import { AppError, bakuParts, sha256 } from '../shared';

/** SEC-65: open `pending_payment` orders per cart token or customer. */
export const MAX_OPEN_ORDERS = 3;
const MAX_TTL_MINUTES = 60;
const STOCK_CODES = new Set(['out-of-stock', 'insufficient-stock']);

const invalid = (pointer: string, code: string) =>
  new AppError('validation', 'The order cannot be placed.', [
    { pointer, code, message: 'Sifariş qəbul edilmədi.' },
  ]);

const outOfStock = (extensions: Record<string, unknown> = {}) =>
  new DomainProblem('out-of-stock', 'An item is no longer in stock.', extensions);

async function checkoutSettings(tx: Db) {
  const rows = await tx
    .select({ key: storeSettings.key, value: storeSettings.value })
    .from(storeSettings)
    .where(
      inArray(storeSettings.key, [
        'store.guest_checkout_enabled',
        'stock.reservation_ttl_minutes',
        'order.number_prefix',
      ]),
    );
  const read = (key: string) => rows.find((r) => r.key === key)?.value;
  const ttl = read('stock.reservation_ttl_minutes');
  const prefix = read('order.number_prefix');
  return {
    // Fail closed: only an explicit `true` lets a guest order.
    guestCheckout: read('store.guest_checkout_enabled') === true,
    ttlMinutes:
      typeof ttl === 'number' && Number.isInteger(ttl) && ttl >= 1
        ? Math.min(ttl, MAX_TTL_MINUTES)
        : 30,
    prefix: typeof prefix === 'string' && /^[A-Z]{1,8}$/.test(prefix) ? prefix : 'MG',
  };
}

/**
 * The buyer's own active cart, row-locked until commit. Never creates: a customer's cart, or the
 * unexpired guest cart of the cookie token (same ownership rule as the cart writes, SEC-67).
 */
async function lockCart(tx: Db, actor: CartActor, now: Date): Promise<string | null> {
  let owner;
  if (actor.kind === 'customer') owner = eq(carts.customerId, actor.customerId);
  else if (actor.token === undefined) return null;
  else {
    owner = and(
      eq(carts.guestTokenHash, sha256(actor.token)),
      isNull(carts.customerId),
      gt(carts.expiresAt, now),
    );
  }
  const [row] = await tx
    .select({ id: carts.id })
    .from(carts)
    .where(and(owner, eq(carts.status, 'active')))
    .for('update');
  return row?.id ?? null;
}

/** Every line must be sellable as shown; otherwise the buyer gets the current cart back. */
function assertCartSellable(view: Cart): void {
  if (!view.hasIssues) return;
  const codes = view.lines.flatMap((l) => l.issues.map((i) => i.code));
  if (codes.every((c) => STOCK_CODES.has(c))) throw outOfStock({ cart: view });
  throw new DomainProblem('cart-changed', 'The cart changed. Review it and try again.', {
    cart: view,
  });
}

/** ADR-022 §4: the restriction comes from the flags just re-read, never from the client. */
function assertAttested(restricted: boolean, body: CheckoutOrderBody): void {
  const given = body.ageAttestation;
  if (restricted && !(given?.confirmed === true && given.version === AGE_ATTESTATION_VERSION)) {
    throw new DomainProblem('age-attestation-required', 'Confirm that you are 18 or older.', {
      version: AGE_ATTESTATION_VERSION,
    });
  }
}

function pickupPointOf(method: DeliveryQuoteMethod, body: CheckoutOrderBody) {
  if (method.type !== 'pickup') {
    if (body.pickupPointId !== undefined) throw invalid('/body/pickupPointId', 'not_allowed');
    if (!body.address.streetLine) throw invalid('/body/address/streetLine', 'required');
    return null;
  }
  const point = method.pickupPoints.find((p) => p.id === body.pickupPointId);
  if (!point) throw invalid('/body/pickupPointId', 'unavailable');
  return point;
}

/** Units each stock source must give up: variants, gift box parts, custom boxes and packaging. */
function stockDemand(lines: readonly CartLine[], variants: Map<string, VariantRow>) {
  const demand = new Map<string, number>();
  const want = (key: string, units: number) => demand.set(key, (demand.get(key) ?? 0) + units);
  for (const l of lines) {
    if (l.variantId) {
      const parts = variants.get(l.variantId)?.parts ?? [];
      if (parts.length === 0) want(l.variantId, l.quantity);
      for (const part of parts) want(part.stockId, part.perUnit * l.quantity);
    }
    if (l.packagingId) want(l.packagingId, l.quantity);
    for (const i of l.items) want(i.variantId, i.quantity * l.quantity);
  }
  return demand;
}

/**
 * Conditional `UPDATE ... WHERE on_hand - reserved >= qty` per stock row (domain-model §3.2), in
 * inventory id order to avoid deadlocks. A shortfall throws and rolls the whole order back.
 */
async function holdStock(tx: Db, demand: Map<string, number>, now: Date) {
  const keys = [...demand.keys()];
  const items = await tx
    .select({
      id: inventoryItems.id,
      variantId: inventoryItems.variantId,
      packagingId: inventoryItems.packagingOptionId,
    })
    .from(inventoryItems)
    .where(
      or(inArray(inventoryItems.variantId, keys), inArray(inventoryItems.packagingOptionId, keys)),
    )
    .orderBy(asc(inventoryItems.id));
  if (items.length !== keys.length) throw outOfStock();
  const held = [];
  for (const item of items) {
    const quantity = demand.get(item.variantId ?? item.packagingId ?? '')!;
    const [after] = await tx
      .update(inventoryItems)
      .set({
        reserved: sql`${inventoryItems.reserved} + ${quantity}`,
        version: sql`${inventoryItems.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(inventoryItems.id, item.id),
          sql`${inventoryItems.onHand} - ${inventoryItems.reserved} >= ${quantity}`,
        ),
      )
      .returning({ onHand: inventoryItems.onHand, reserved: inventoryItems.reserved });
    if (!after) throw outOfStock();
    held.push({ itemId: item.id, quantity, ...after });
  }
  return held;
}

async function nextOrderNumber(tx: Db, prefix: string, now: Date): Promise<string> {
  const year = bakuParts(now).year;
  const [row] = await tx
    .insert(numberSequences)
    .values({ scope: `order:${year}`, lastValue: 1 })
    .onConflictDoUpdate({
      target: numberSequences.scope,
      set: { lastValue: sql`${numberSequences.lastValue} + 1` },
    })
    .returning({ value: numberSequences.lastValue });
  return `${prefix}-${year}-${String(row!.value).padStart(6, '0')}`;
}

/** Immutable name, SKU and price snapshots. The lines passed in have no issues, so are complete. */
async function writeLines(
  tx: Db,
  orderId: string,
  lines: readonly CartLine[],
  variants: Map<string, VariantRow>,
  lineDiscounts: readonly number[],
): Promise<void> {
  for (const [position, l] of lines.entries()) {
    const [row] = await tx
      .insert(orderLines)
      .values({
        orderId,
        type: l.type,
        productId: l.variantId ? variants.get(l.variantId)!.productId : null,
        variantId: l.variantId,
        packagingOptionId: l.packagingId,
        nameSnapshot: l.name ?? l.sku!,
        skuSnapshot: l.sku!,
        unitPriceMinor: l.unitPrice!.amountMinor,
        quantity: l.quantity,
        lineDiscountMinor: lineDiscounts[position] ?? 0,
        giftMessage: l.giftMessage,
        position,
        ageRestricted: l.ageRestricted,
      })
      .returning({ id: orderLines.id });
    if (l.items.length === 0) continue;
    await tx.insert(orderLineChildren).values(
      l.items.map((i) => {
        const sku = variants.get(i.variantId)!.sku;
        return {
          orderLineId: row!.id,
          variantId: i.variantId,
          nameSnapshot: i.name ?? sku,
          skuSnapshot: sku,
          unitPriceMinor: i.unitPrice!.amountMinor,
          quantity: i.quantity,
        };
      }),
    );
  }
}

async function zoneSnapshot(tx: Db, address: CheckoutOrderBody['address'], locale: string) {
  const zoneId = await zoneOf(tx, address);
  const names = await tx
    .select({ locale: deliveryZoneTranslations.locale, name: deliveryZoneTranslations.name })
    .from(deliveryZoneTranslations)
    .where(eq(deliveryZoneTranslations.zoneId, zoneId!));
  const own = names.find((z) => z.locale === locale) ?? names.find((z) => z.locale === 'az');
  return { zoneId, zoneName: own?.name ?? null };
}

export interface Placement {
  readonly actor: CartActor;
  readonly body: CheckoutOrderBody;
  readonly now: Date;
  readonly payments: Pick<PaymentRuntime, 'provider'>;
}

/** The order transaction (SEC-64): revalidate, reprice, reserve, snapshot. */
async function createOrder(tx: Db, input: Placement) {
  const { actor, body, now } = input;
  const settings = await checkoutSettings(tx);
  if (actor.kind === 'guest' && !settings.guestCheckout) {
    throw new AppError('unauthenticated', 'Sign in to place an order.');
  }
  // The cart lock serialises orders of one cart, so the open-order count below is exact.
  const cartId = await lockCart(tx, actor, now);
  const view = await loadCartView(tx, cartId, body.locale, now);
  if (cartId === null || view.lines.length === 0) throw invalid('/body', 'empty_cart');

  const [open] = await tx
    .select({ n: count() })
    .from(orders)
    .where(
      and(
        eq(orders.status, 'pending_payment'),
        actor.kind === 'customer'
          ? eq(orders.customerId, actor.customerId)
          : eq(orders.cartId, cartId),
      ),
    );
  if ((open?.n ?? 0) >= MAX_OPEN_ORDERS) {
    throw new AppError('conflict', 'There are too many unpaid orders. Try again later.');
  }
  assertCartSellable(view);
  const restricted = view.lines.some((l) => l.ageRestricted);
  assertAttested(restricted, body);

  const subtotal = view.subtotal.amountMinor;
  const methods = await quoteMethods(tx, body.address, subtotal, body.locale);
  const method = methods.find((m) => m.methodId === body.deliveryMethodId);
  if (!method) throw invalid('/body/deliveryMethodId', 'unavailable');
  const point = pickupPointOf(method, body);
  const variants = await loadVariants(tx, [
    ...new Set(
      view.lines.flatMap((l) => [
        ...(l.variantId ? [l.variantId] : []),
        ...l.items.map((i) => i.variantId),
      ]),
    ),
  ]);
  // The server recomputes every amount; the client total is only a staleness check.
  const priced = await priceOrderPromotions(tx, {
    cartId: cartId!,
    view,
    variants,
    deliveryMinor: method.price.amountMinor,
    customerId: actor.kind === 'customer' ? actor.customerId : null,
    now,
  });
  const discount = priced.orderDiscountMinor;
  const delivery = method.price.amountMinor - priced.deliveryDiscountMinor;
  const total = subtotal - discount + delivery;
  if (total !== body.expectedTotalMinor) {
    throw new DomainProblem('cart-changed', 'Prices changed. Review the order and try again.', {
      cart: view,
      deliveryPrice: azn(delivery),
      total: azn(total),
    });
  }

  const held = await holdStock(tx, stockDemand(view.lines, variants), now);
  const zone = await zoneSnapshot(tx, body.address, body.locale);

  // Last lock taken: the yearly counter row is held only until commit.
  const number = await nextOrderNumber(tx, settings.prefix, now);
  const customerId = actor.kind === 'customer' ? actor.customerId : null;
  const [order] = await tx
    .insert(orders)
    .values({
      number,
      customerId,
      cartId,
      contactEmail: body.contact.email,
      contactPhone: body.contact.phone,
      contactName: body.contact.name,
      paymentStatus: 'initiated',
      paymentMethod: 'online',
      subtotalMinor: subtotal,
      discountMinor: discount,
      deliveryMinor: delivery,
      promotionId: priced.applied?.promotionId ?? null,
      couponId: priced.applied?.couponId ?? null,
      promotionName: priced.applied?.nameSnapshot ?? null,
      couponCode: priced.applied?.codeSnapshot ?? null,
      taxMinor: 0,
      totalMinor: total,
      isTest: input.payments.provider.testMode,
      placedAt: now,
      createdAt: now,
      updatedAt: now,
      termsAcceptedAt: now,
      locale: body.locale,
      requiresAgeCheck: restricted,
      ageAttestedAt: restricted ? now : null,
      ageAttestationVersion: restricted ? AGE_ATTESTATION_VERSION : null,
    })
    .returning({ id: orders.id });
  const orderId = order!.id;
  await writeLines(tx, orderId, view.lines, variants, priced.lineDiscountMinor);
  if (priced.applied) {
    const reserved = await reserveRedemption(tx, {
      promotionId: priced.applied.promotionId,
      couponId: priced.applied.couponId,
      orderId,
      customerId,
    });
    // Limits ran out between the cart and now: roll the whole order back, reserving no stock.
    if (reserved === 'limit_reached') {
      throw new DomainProblem('cart-changed', 'The coupon is no longer available.', {
        cart: view,
        coupon: 'unavailable',
      });
    }
  }
  if (total > 0) await insertPayment(tx, { id: orderId, totalMinor: total }, input.payments, now);

  if (!point) {
    const a = body.address;
    await tx.insert(orderAddresses).values({
      orderId,
      recipientName: body.contact.name,
      phone: body.contact.phone,
      city: a.city,
      district: a.district ?? null,
      streetLine: a.streetLine!,
      building: a.building ?? null,
      apartment: a.apartment ?? null,
      notes: a.notes ?? null,
    });
  }
  await tx.insert(shipments).values({
    orderId,
    deliveryMethodId: method.methodId,
    deliveryZoneId: zone.zoneId,
    methodCode: method.code,
    methodName: method.name,
    zoneName: zone.zoneName,
    type: method.type,
    priceMinor: method.price.amountMinor,
    pickupPointName: point?.name ?? null,
    pickupPointAddress: point?.address ?? null,
    createdAt: now,
    updatedAt: now,
  });

  const expiresAt = new Date(now.getTime() + settings.ttlMinutes * 60_000);
  for (const h of held) {
    const [reservation] = await tx
      .insert(stockReservations)
      .values({
        orderId,
        inventoryItemId: h.itemId,
        quantity: h.quantity,
        expiresAt,
        createdAt: now,
      })
      .returning({ id: stockReservations.id });
    await tx.insert(inventoryMovements).values({
      inventoryItemId: h.itemId,
      type: 'reservation',
      deltaOnHand: 0,
      deltaReserved: h.quantity,
      onHandAfter: h.onHand,
      reservedAfter: h.reserved,
      reservationId: reservation!.id,
      orderId,
      at: now,
    });
  }
  const statusActor = { type: 'customer', id: customerId } as const;
  for (const [kind, to] of [
    ['order', 'pending_payment'],
    ['payment', 'initiated'],
  ] as const) {
    await recordStatusEvent(tx, { orderId, kind, from: null, to, actor: statusActor, at: now });
  }
  return { orderId, orderNumber: number, totalMinor: total };
}

/**
 * `POST /checkout/orders`. The order and the replay record commit together. The key is scoped to
 * the buyer (customer id or cart-token hash), so nobody else can replay the response.
 */
export async function placeOrder(db: Db, input: Placement & { idempotencyKey: string }) {
  const { actor } = input;
  let scope: string;
  if (actor.kind === 'customer') scope = `customer:${actor.customerId}`;
  // A guest without a cart cookie has no cart, so there is nothing to order or replay.
  else if (actor.token === undefined) throw invalid('/body', 'empty_cart');
  else scope = `cart:${sha256(actor.token).toString('hex')}`;
  const out = await runIdempotent(db, {
    scope,
    key: input.idempotencyKey,
    endpoint: 'POST /checkout/orders',
    body: input.body,
    now: input.now,
    work: async (tx) => ({ status: 201, body: await createOrder(tx, input) }),
  });
  return out.body;
}
