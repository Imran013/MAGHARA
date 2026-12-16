import { eq } from 'drizzle-orm';
import {
  deliveryMethods,
  deliveryRates,
  inventoryItems,
  orderAccessTokens,
  orders,
  rateLimits,
} from '@/db/schema';
import type { DbHandle } from '@/db/driver';
import { createCartRoutes } from '@/server/cart';
import { createCheckoutRoutes } from '@/server/checkout';
import { createOrderRoutes } from '@/server/orders';
import { createPaymentRoutes, createPaymentRuntime, type PaymentRuntime } from '@/server/payments';
import { createAdminCatalogTaxonomyRoutes } from '@/server/admin-api';
import { createCustomerEnv } from '../../helpers/customer';
import { ORIGIN } from '../../helpers/http';
import { createStaffEnv, signedIn } from '../../helpers/staff';
import { deliverySeed } from '@/db/seed/delivery';
import { added, createCartEnv, shopRequest, type CartEnv } from '../cart/helpers';

export type CheckoutEnv = CartEnv & {
  checkout: ReturnType<typeof createCheckoutRoutes>;
  orderRoutes: ReturnType<typeof createOrderRoutes>;
  courierId: string;
  payments: PaymentRuntime;
  paymentRoutes: ReturnType<typeof createPaymentRoutes>;
};

/** The sandbox adapter on the test origin. */
export const testPayments = () =>
  createPaymentRuntime({
    APP_ENV: 'test',
    APP_ORIGIN: ORIGIN,
    PAYMENT_PROVIDER: 'sandbox',
    SANDBOX_WEBHOOK_SECRET: 'ab'.repeat(32),
  });

/** A cart environment on an existing database (real PostgreSQL), mirroring `createCartEnv`. */
async function cartEnvOn(handle: DbHandle): Promise<CartEnv> {
  const staff = await createStaffEnv(undefined, handle);
  const user = (name: string, permissions: string[]) => signedIn(staff, name, permissions);
  const c = {
    env: staff,
    routes: createAdminCatalogTaxonomyRoutes({ deps: staff.deps }),
    writer: await user('Catalog Writer', ['catalog.read', 'catalog.write']),
    publisher: await user('Catalog Publisher', [
      'catalog.read',
      'catalog.write',
      'catalog.publish',
    ]),
    reader: await user('Catalog Reader', ['catalog.read']),
  };
  const customers = await createCustomerEnv(undefined, handle);
  const routes = createCartRoutes({ deps: staff.deps });
  return { c, customers, routes, close: () => staff.close() };
}

export async function createCheckoutEnv(handle?: DbHandle): Promise<CheckoutEnv> {
  const env = handle ? await cartEnvOn(handle) : await createCartEnv();
  const db = env.c.env.handle.db;
  await deliverySeed.run(db);
  const [courier] = await db
    .select({ id: deliveryMethods.id })
    .from(deliveryMethods)
    .where(eq(deliveryMethods.code, 'courier'));
  await db
    .update(deliveryRates)
    .set({ priceMinor: 700 })
    .where(eq(deliveryRates.methodId, courier!.id));
  const payments = testPayments();
  return {
    ...env,
    payments,
    paymentRoutes: createPaymentRoutes({ deps: env.c.env.deps, payments }),
    checkout: createCheckoutRoutes({ deps: env.c.env.deps, payments }),
    orderRoutes: createOrderRoutes({ deps: env.c.env.deps }),
    courierId: courier!.id,
  };
}

export const orderBody = (
  env: CheckoutEnv,
  expectedTotalMinor: number,
  extra: Record<string, unknown> = {},
) => ({
  contact: { name: 'Aysel Mammadova', email: 'buyer@example.invalid', phone: '+994501234567' },
  deliveryMethodId: env.courierId,
  address: { city: 'Bakı', streetLine: 'Nizami küç. 1' },
  expectedTotalMinor,
  termsAccepted: true,
  ...extra,
});

export function placeOrder(
  env: CheckoutEnv,
  body: unknown,
  cookie: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return env.checkout.orderCreate(
    shopRequest('/api/v1/checkout/orders', {
      method: 'POST',
      body,
      cookie,
      headers: { 'idempotency-key': crypto.randomUUID(), ...headers },
    }),
  );
}

/** A guest cart holding `quantity` of the variant; returns its cookie. */
export const cartWith = async (env: CheckoutEnv, variantId: string, quantity = 1, cookie = '') =>
  (await added(env, { variantId, quantity }, cookie)).cookie;

export const status = (env: CheckoutEnv, orderNumber: string, cookie = '') =>
  env.orderRoutes.status(shopRequest(`/api/v1/orders/${orderNumber}/status`, { cookie }), {
    params: Promise.resolve({ orderNumber }),
  } as never);

export const orderByNumber = async (env: CheckoutEnv, number: string) => {
  const [row] = await env.c.env.handle.db.select().from(orders).where(eq(orders.number, number));
  return row!;
};

export const stockOf = async (env: CheckoutEnv, itemId: string) => {
  const [row] = await env.c.env.handle.db
    .select({ onHand: inventoryItems.onHand, reserved: inventoryItems.reserved })
    .from(inventoryItems)
    .where(eq(inventoryItems.id, itemId));
  return row!;
};

export const tokenRows = (env: CheckoutEnv) => env.c.env.handle.db.select().from(orderAccessTokens);

export const clearRateLimits = (env: CheckoutEnv) => env.c.env.handle.db.delete(rateLimits);
