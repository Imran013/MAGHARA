import 'server-only';
import { and, asc, eq, gt, inArray, isNull, lte, notExists, sql } from 'drizzle-orm';
import { cartLineChildren, cartLines, carts, coupons, orders } from '@/db/schema';
import type { CartLineCreateBody, CartLinePatchBody } from '@/contracts/cart';
import type { Locale } from '@/contracts/locales';
import { validateBox } from '@/lib/box-builder/service';
import type { Db } from '../context';
import { authenticateCustomer } from '../customer';
import { failClosed, hit, windowRetryAfter } from '../ratelimit';
import { AppError, generateToken, pgViolation, sha256, type FieldError } from '../shared';
import { CART_TTL_SECONDS, readCartCookie } from './cookie';
import { normalizeCouponCode } from '../promotions';
import type { PricedCart } from './priced';
import { cartLimits, loadCartPricing, loadCartView, loadVariants, sellable } from './view';

/** api-contracts.md section 5.6: new guest carts per IP. */
export const CART_CREATE_LIMIT = 30;
const CART_CREATE_WINDOW_MS = 60 * 60 * 1000;

/** Who owns the cart of a request. A live customer session wins over the guest cookie. */
export type CartActor =
  | { readonly kind: 'customer'; readonly customerId: string }
  | { readonly kind: 'guest'; readonly token: string | undefined };

export async function resolveCartActor(
  db: Db,
  cookieHeader: string | null,
  now: Date,
): Promise<CartActor> {
  try {
    const customer = await authenticateCustomer(db, cookieHeader, now);
    return { kind: 'customer', customerId: customer.customerId };
  } catch (error) {
    if (!(error instanceof AppError) || error.slug !== 'unauthenticated') throw error;
    return { kind: 'guest', token: readCartCookie(cookieHeader) };
  }
}

const expiry = (now: Date) => new Date(now.getTime() + CART_TTL_SECONDS * 1000);

/** The actor's active cart id, optionally row-locked. Never creates. */
export async function findCart(db: Db, actor: CartActor, now: Date, lock = false): Promise<string | null> {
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
  const query = db
    .select({ id: carts.id })
    .from(carts)
    .where(and(owner, eq(carts.status, 'active')));
  const [row] = lock ? await query.for('update') : await query;
  return row?.id ?? null;
}

/**
 * The locked cart for a write, created on first use (SEC-67). A guest always gets a fresh token:
 * a presented value that matches nothing is never adopted (no fixation).
 */
async function ensureCart(
  tx: Db,
  actor: CartActor,
  now: Date,
  clientIp?: string,
): Promise<{ id: string; token: string | undefined }> {
  const found = await findCart(tx, actor, now, true);
  if (found) return { id: found, token: actor.kind === 'guest' ? actor.token : undefined };
  if (actor.kind === 'guest') {
    // Fresh carts would bypass the per-cart open-order cap. A database fault is 503, never allowed.
    const key = `cart-create:ip:${clientIp ?? 'unknown'}`;
    if ((await failClosed(() => hit(tx, key, CART_CREATE_WINDOW_MS, now))) > CART_CREATE_LIMIT) {
      throw new AppError('rate-limited', 'Too many new carts. Try again later.', undefined, {
        retryAfterSeconds: windowRetryAfter(now, CART_CREATE_WINDOW_MS),
      });
    }
    const token = generateToken();
    const [row] = await tx
      .insert(carts)
      .values({ guestTokenHash: sha256(token), expiresAt: expiry(now) })
      .returning({ id: carts.id });
    return { id: row!.id, token };
  }
  // A concurrent first write of the same customer loses the partial unique index and reuses it.
  await tx
    .insert(carts)
    .values({ customerId: actor.customerId, expiresAt: expiry(now) })
    .onConflictDoNothing();
  const id = await findCart(tx, actor, now, true);
  if (!id) throw new AppError('conflict', 'The cart changed. Try again.');
  return { id, token: undefined };
}

const touch = (tx: Db, cartId: string, now: Date) =>
  tx
    .update(carts)
    .set({ expiresAt: expiry(now), updatedAt: now })
    .where(eq(carts.id, cartId));

const invalid = (errors: readonly FieldError[]) =>
  new AppError('validation', 'The cart line cannot be added or changed.', errors);
const fieldError = (pointer: string, code: string): FieldError => ({
  pointer,
  code,
  message: 'Səbət sətri qəbul edilmədi.',
});
const lineNotFound = () => new AppError('not-found', 'Not found.');

export interface CartWrite {
  readonly cart: PricedCart;
  /** Guest token to (re)send in `__Host-mg_cart`; undefined for customers. */
  readonly token: string | undefined;
}

export async function getCart(
  db: Db,
  actor: CartActor,
  now: Date,
  locale: Locale,
): Promise<PricedCart> {
  return loadCartView(db, await findCart(db, actor, now), locale, now);
}

/** Rolls the write back when the resulting line cannot be sold. */
function assertSellable(view: PricedCart, lineId: string, pointer: string): void {
  const issues = view.lines.find((l) => l.id === lineId)?.issues ?? [];
  if (issues.length > 0) throw invalid(issues.map((i) => fieldError(pointer, i.code)));
}

/** Everything a new line references is checked before anything is written. */
async function assertAddable(tx: Db, body: CartLineCreateBody): Promise<void> {
  if (body.type === 'custom_box') {
    const checked = await validateBox(tx, {
      packagingId: body.packagingId,
      items: body.items,
      ...(body.giftMessage ? { giftMessage: body.giftMessage } : {}),
    });
    if (checked.valid) return;
    throw invalid(
      checked.errors.map((e) =>
        fieldError(
          `/body${e.path}`,
          e.code === 'unpublished' || e.code === 'age-restricted' ? 'unavailable' : e.code,
        ),
      ),
    );
  }
  const variant = (await loadVariants(tx, [body.variantId])).get(body.variantId);
  // One answer for unknown, unpublished and hidden items: nothing leaks.
  if (!variant || !sellable(variant)) {
    throw invalid([fieldError('/body/variantId', 'unavailable')]);
  }
}

export async function addCartLine(
  db: Db,
  actor: CartActor,
  now: Date,
  locale: Locale,
  body: CartLineCreateBody,
  clientIp: string | undefined,
): Promise<CartWrite> {
  try {
    return await db.transaction(async (tx) => {
      const limits = await cartLimits(tx);
      if (body.quantity > limits.maxQuantityPerLine) {
        throw invalid([fieldError('/body/quantity', 'quantity-over-limit')]);
      }
      await assertAddable(tx, body);

      const cart = await ensureCart(tx, actor, now, clientIp);
      const lines = await tx
        .select({
          id: cartLines.id,
          variantId: cartLines.variantId,
          quantity: cartLines.quantity,
          position: cartLines.position,
        })
        .from(cartLines)
        .where(eq(cartLines.cartId, cart.id));
      const same =
        body.type === 'custom_box' ? undefined : lines.find((l) => l.variantId === body.variantId);
      let lineId: string;
      if (same) {
        const quantity = same.quantity + body.quantity;
        if (quantity > limits.maxQuantityPerLine) {
          throw invalid([fieldError('/body/quantity', 'quantity-over-limit')]);
        }
        await tx
          .update(cartLines)
          .set({
            quantity,
            ...(body.giftMessage !== undefined ? { giftMessage: body.giftMessage || null } : {}),
          })
          .where(eq(cartLines.id, same.id));
        lineId = same.id;
      } else {
        if (lines.length >= limits.maxLines) {
          throw invalid([fieldError('/body', 'too-many-lines')]);
        }
        const [row] = await tx
          .insert(cartLines)
          .values({
            cartId: cart.id,
            ...(body.type === 'custom_box'
              ? { type: 'custom_box', packagingOptionId: body.packagingId }
              : { type: 'variant', variantId: body.variantId }),
            quantity: body.quantity,
            giftMessage: body.giftMessage || null,
            position: lines.reduce((max, l) => Math.max(max, l.position + 1), 0),
          })
          .returning({ id: cartLines.id });
        lineId = row!.id;
        if (body.type === 'custom_box') {
          const cartLineId = lineId;
          await tx.insert(cartLineChildren).values(body.items.map((i) => ({ ...i, cartLineId })));
        }
      }
      await touch(tx, cart.id, now);
      const view = await loadCartView(tx, cart.id, locale, now);
      assertSellable(view, lineId, '/body/quantity');
      return { cart: view, token: cart.token };
    });
  } catch (error) {
    // The database's own 50-line trigger is the backstop.
    if (pgViolation(error)?.constraint === 'cart_lines_limit_ck') {
      throw invalid([fieldError('/body', 'too-many-lines')]);
    }
    throw error;
  }
}

/** The line, only if it belongs to the actor's cart (SEC-46): otherwise the same 404. */
async function ownLine(tx: Db, actor: CartActor, now: Date, lineId: string) {
  const cartId = await findCart(tx, actor, now, true);
  if (!cartId) throw lineNotFound();
  const [line] = await tx
    .select({ id: cartLines.id, quantity: cartLines.quantity })
    .from(cartLines)
    .where(and(eq(cartLines.id, lineId), eq(cartLines.cartId, cartId)));
  if (!line) throw lineNotFound();
  return { cartId, line };
}

const tokenOf = (actor: CartActor) => (actor.kind === 'guest' ? actor.token : undefined);

export async function updateCartLine(
  db: Db,
  actor: CartActor,
  now: Date,
  locale: Locale,
  lineId: string,
  body: CartLinePatchBody,
): Promise<CartWrite> {
  return db.transaction(async (tx) => {
    const { cartId, line } = await ownLine(tx, actor, now, lineId);
    const limits = await cartLimits(tx);
    if (body.quantity !== undefined && body.quantity > limits.maxQuantityPerLine) {
      throw invalid([fieldError('/body/quantity', 'quantity-over-limit')]);
    }
    await tx
      .update(cartLines)
      .set({
        ...(body.quantity !== undefined ? { quantity: body.quantity } : {}),
        ...(body.giftMessage !== undefined ? { giftMessage: body.giftMessage || null } : {}),
      })
      .where(and(eq(cartLines.id, line.id), eq(cartLines.cartId, cartId)));
    await touch(tx, cartId, now);
    const view = await loadCartView(tx, cartId, locale, now);
    // Lowering a quantity or editing the message always works, so a broken line can be fixed.
    if (body.quantity !== undefined && body.quantity > line.quantity) {
      assertSellable(view, line.id, '/body/quantity');
    }
    return { cart: view, token: tokenOf(actor) };
  });
}

export async function removeCartLine(
  db: Db,
  actor: CartActor,
  now: Date,
  locale: Locale,
  lineId: string,
): Promise<CartWrite> {
  return db.transaction(async (tx) => {
    const { cartId, line } = await ownLine(tx, actor, now, lineId);
    await tx.delete(cartLines).where(and(eq(cartLines.id, line.id), eq(cartLines.cartId, cartId)));
    await touch(tx, cartId, now);
    return { cart: await loadCartView(tx, cartId, locale, now), token: tokenOf(actor) };
  });
}

/**
 * Login merge (SEC-67): guest lines move into the customer cart, equal variants are summed and
 * capped, lines past the limit are dropped, and the guest cart (so its token) is deleted.
 */
export async function mergeGuestCart(
  db: Db,
  customerId: string,
  token: string,
  now: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    const guestId = await findCart(tx, { kind: 'guest', token }, now, true);
    if (!guestId) return;
    const limits = await cartLimits(tx);
    const target = await ensureCart(tx, { kind: 'customer', customerId }, now);
    const mine = await tx.select().from(cartLines).where(eq(cartLines.cartId, target.id));
    const theirs = await tx
      .select()
      .from(cartLines)
      .where(eq(cartLines.cartId, guestId))
      .orderBy(asc(cartLines.position), asc(cartLines.createdAt), asc(cartLines.id));
    let count = mine.length;
    let position = mine.reduce((max, l) => Math.max(max, l.position + 1), 0);
    for (const line of theirs) {
      const same = line.variantId ? mine.find((l) => l.variantId === line.variantId) : undefined;
      if (same) {
        await tx
          .update(cartLines)
          .set({
            quantity: Math.min(same.quantity + line.quantity, limits.maxQuantityPerLine),
            giftMessage: sql`coalesce(${cartLines.giftMessage}, ${line.giftMessage})`,
          })
          .where(eq(cartLines.id, same.id));
      } else if (count < limits.maxLines) {
        await tx
          .update(cartLines)
          .set({
            cartId: target.id,
            position: position++,
            quantity: Math.min(line.quantity, limits.maxQuantityPerLine),
          })
          .where(eq(cartLines.id, line.id));
        count += 1;
      }
    }
    await tx.delete(carts).where(eq(carts.id, guestId));
    await touch(tx, target.id, now);
  });
}

/**
 * Deletes expired guest carts (lines cascade). A cart an order points to is kept, and a row locked
 * by an in-flight write is left for the next run. Returns the number deleted.
 */
export async function purgeExpiredGuestCarts(db: Db, now: Date): Promise<number> {
  const expired = db
    .select({ id: carts.id })
    .from(carts)
    .where(
      and(
        isNull(carts.customerId),
        eq(carts.status, 'active'),
        lte(carts.expiresAt, now),
        notExists(db.select({ id: orders.id }).from(orders).where(eq(orders.cartId, carts.id))),
      ),
    )
    .for('update', { skipLocked: true });
  const rows = await db.delete(carts).where(inArray(carts.id, expired)).returning({ id: carts.id });
  return rows.length;
}

/** Coupon validation attempts (api-contracts.md section 3): per IP and per cart, fixed windows. */
export const COUPON_IP_LIMIT = 20;
export const COUPON_CART_LIMIT = 10;
const COUPON_WINDOW_MS = 10 * 60 * 1000;

const couponInvalid = () =>
  new AppError('validation', 'The coupon is invalid or not applicable.', [
    {
      pointer: '/body/code',
      code: 'coupon-invalid',
      message: 'Kupon etibarsızdır və ya tətbiq oluna bilmir.',
    },
  ]);
const couponBelowMinimum = (minOrderMinor: number) =>
  new AppError('validation', 'The cart is below the coupon minimum order.', [
    {
      pointer: '/body/code',
      code: 'coupon-below-minimum',
      message: `Kupon üçün minimum sifariş məbləği ${(minOrderMinor / 100).toFixed(2)} AZN-dir.`,
    },
  ]);

async function throttleCoupon(
  db: Db,
  keys: readonly string[],
  limits: readonly number[],
  now: Date,
): Promise<void> {
  // Outside the apply transaction: a refused attempt must still count.
  for (const [i, key] of keys.entries()) {
    if ((await failClosed(() => hit(db, key, COUPON_WINDOW_MS, now))) > (limits[i] ?? 0)) {
      throw new AppError('rate-limited', 'Too many coupon attempts. Try again later.', undefined, {
        retryAfterSeconds: windowRetryAfter(now, COUPON_WINDOW_MS),
      });
    }
  }
}

export async function applyCartCoupon(
  db: Db,
  actor: CartActor,
  now: Date,
  locale: Locale,
  rawCode: string,
  clientIp: string | undefined,
): Promise<CartWrite> {
  const existing = await findCart(db, actor, now);
  await throttleCoupon(
    db,
    [`coupon:ip:${clientIp ?? 'unknown'}`, ...(existing ? [`coupon:cart:${existing}`] : [])],
    [COUPON_IP_LIMIT, COUPON_CART_LIMIT],
    now,
  );
  const code = normalizeCouponCode(rawCode);
  if (!existing || !code) throw couponInvalid();
  return db.transaction(async (tx) => {
    const cartId = await findCart(tx, actor, now, true);
    if (!cartId) throw couponInvalid();
    const [coupon] = await tx
      .select({ id: coupons.id })
      .from(coupons)
      .where(eq(coupons.code, code));
    if (!coupon) throw couponInvalid();
    await tx.update(carts).set({ couponId: coupon.id }).where(eq(carts.id, cartId));
    await touch(tx, cartId, now);
    const priced = await loadCartPricing(tx, cartId, locale, now);
    // Throwing rolls the tentative coupon back. `not_better` is kept: it may win later.
    if (priced.couponOutcome === 'invalid') throw couponInvalid();
    if (priced.couponOutcome === 'not_applicable') {
      const min = priced.couponMinOrderMinor;
      throw min !== null && priced.cart.subtotal.amountMinor < min
        ? couponBelowMinimum(min)
        : couponInvalid();
    }
    return { cart: priced.cart, token: tokenOf(actor) };
  });
}

export async function removeCartCoupon(
  db: Db,
  actor: CartActor,
  now: Date,
  locale: Locale,
): Promise<CartWrite> {
  return db.transaction(async (tx) => {
    const cartId = await findCart(tx, actor, now, true);
    if (cartId) {
      await tx.update(carts).set({ couponId: null }).where(eq(carts.id, cartId));
      await touch(tx, cartId, now);
    }
    return { cart: await loadCartView(tx, cartId, locale, now), token: tokenOf(actor) };
  });
}
