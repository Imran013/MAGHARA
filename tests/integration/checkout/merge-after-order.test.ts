import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { customerRequest, signedInCustomer, CUSTOMER_PASSWORD } from '../../helpers/customer';
import { makeItem, readCart } from '../cart/helpers';
import { cartWith, createCheckoutEnv, orderBody, placeOrder, type CheckoutEnv } from './helpers';

let env: CheckoutEnv;
beforeAll(async () => {
  env = await createCheckoutEnv();
});
afterAll(async () => {
  await env.close();
});

describe('login merge after a guest order (VC-M5-05)', () => {
  it('still merges and invalidates the guest token when an order references the cart', async () => {
    const item = await makeItem(env);
    const guest = await cartWith(env, item.variantId);
    const placed = await placeOrder(env, orderBody(env, item.priceMinor + 700), guest);
    expect(placed.status).toBe(201);
    const customer = await signedInCustomer(env.customers);
    const res = await env.customers.routes.login(
      customerRequest('/api/v1/auth/login', {
        body: { email: customer.email, password: CUSTOMER_PASSWORD },
        cookie: guest,
      }),
    );
    expect(res.status).toBe(200);
    const cookies = res.headers.getSetCookie();
    expect(cookies).toContainEqual(expect.stringMatching(/^__Host-mg_cart=; Max-Age=0/));
    expect((await readCart(env, guest)).lines).toEqual([]);
    expect((await readCart(env, cookies[0]!.split(';', 1)[0]!)).lines).toHaveLength(1);
  });
});
