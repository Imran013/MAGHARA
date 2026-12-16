import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { carts, productVariants, products, storeSettings } from '@/db/schema';
import { customerRequest, signedInCustomer, CUSTOMER_PASSWORD } from '../../helpers/customer';
import {
  added,
  addLine,
  createCartEnv,
  deleteLine,
  makeGiftBox,
  makeItem,
  makePackaging,
  patchLine,
  readCart,
  shopRequest,
  type CartBody,
  type CartEnv,
} from './helpers';

let env: CartEnv;
let item: Awaited<ReturnType<typeof makeItem>>;
beforeAll(async () => {
  env = await createCartEnv();
  item = await makeItem(env);
});
afterAll(async () => {
  await env.close();
});

const db = () => env.c.env.handle.db;
const cartRows = async () => (await db().select({ id: carts.id }).from(carts)).length;
const setting = (key: string, value: number) =>
  db().update(storeSettings).set({ value }).where(eq(storeSettings.key, key));
const codes = async (res: Response) =>
  ((await res.json()) as { errors?: { code: string }[] }).errors?.map((e) => e.code) ?? [];

describe('guest cart (SEC-67)', () => {
  it('creates no row on GET and a hashed __Host- cookie on the first write', async () => {
    const before = await cartRows();
    expect((await readCart(env)).lines).toEqual([]);
    expect((await readCart(env, '__Host-mg_cart=NOTAREALTOKEN')).lines).toEqual([]);
    expect(await cartRows()).toBe(before);

    const res = await env.routes.lineCreate(
      shopRequest('/api/v1/cart/lines', {
        method: 'POST',
        body: { variantId: item.variantId, quantity: 2 },
      }),
    );
    expect(res.status).toBe(201);
    const header = res.headers.get('set-cookie') ?? '';
    expect(header).toMatch(/^__Host-mg_cart=[A-Z2-7]+; .*Path=\/; Secure; HttpOnly; SameSite=Lax$/);
    const token = header.split(';', 1)[0]!.split('=')[1]!;
    const rows = await db().select({ hash: carts.guestTokenHash }).from(carts);
    expect(
      rows.some((r) =>
        Buffer.from(r.hash ?? [])
          .toString()
          .includes(token),
      ),
    ).toBe(false);
  });

  it('never shows or changes another cart (SEC-46)', async () => {
    const a = await added(env, { variantId: item.variantId, quantity: 1 });
    const b = await added(env, { variantId: item.variantId, quantity: 3 });
    const bLine = b.cart.lines[0]!.id;
    const random = crypto.randomUUID();
    for (const id of [bLine, random]) {
      expect((await patchLine(env, id, { quantity: 2 }, a.cookie)).status).toBe(404);
      expect((await deleteLine(env, id, a.cookie)).status).toBe(404);
      expect((await deleteLine(env, id, '')).status).toBe(404);
    }
    expect((await readCart(env, `${a.cookie}X`)).lines).toEqual([]);
    expect((await readCart(env, b.cookie)).lines[0]!.quantity).toBe(3);
  });

  it('updates and removes its own line, and rejects cross-origin writes', async () => {
    const a = await added(env, { variantId: item.variantId, quantity: 1, giftMessage: ' Salam ' });
    const lineId = a.cart.lines[0]!.id;
    expect(a.cart.lines[0]!.giftMessage).toBe('Salam');
    const patched = await patchLine(env, lineId, { quantity: 4, giftMessage: null }, a.cookie);
    expect(patched.status).toBe(200);
    const body = (await patched.json()) as CartBody;
    expect(body.lines[0]).toMatchObject({ quantity: 4, giftMessage: null, issues: [] });
    expect(body.subtotal.amountMinor).toBe(4 * item.priceMinor);

    const cross = await env.routes.lineCreate(
      shopRequest('/api/v1/cart/lines', {
        method: 'POST',
        body: { variantId: item.variantId, quantity: 1 },
        headers: { origin: 'https://evil.example' },
      }),
    );
    expect(cross.status).toBe(403);
    expect((await deleteLine(env, lineId, a.cookie)).status).toBe(200);
    expect((await readCart(env, a.cookie)).lines).toEqual([]);
  });
});

describe('server authority over money and limits (SEC-63, VC-M5-01/02)', () => {
  it('rejects money fields and non-integer quantities with 422', async () => {
    const bodies: unknown[] = [
      { variantId: item.variantId, quantity: 1, unitPriceMinor: 1 },
      { variantId: item.variantId, quantity: 1, currency: 'USD' },
      ...['2', 2.5, -2, 0, 9007199254740993, 21].map((quantity) => ({
        variantId: item.variantId,
        quantity,
      })),
      { variantId: item.variantId, quantity: 1, giftMessage: 'a'.repeat(201) },
    ];
    const before = await cartRows();
    for (const body of bodies) {
      expect((await addLine(env, body)).res.status, JSON.stringify(body)).toBe(422);
    }
    expect(await cartRows()).toBe(before);
  });

  it('caps the summed quantity of repeated adds', async () => {
    const a = await added(env, { variantId: item.variantId, quantity: 15 });
    const again = await addLine(env, { variantId: item.variantId, quantity: 6 }, a.cookie);
    expect(again.res.status).toBe(422);
    expect(await codes(again.res)).toEqual(['quantity-over-limit']);
    const ok = await added(env, { variantId: item.variantId, quantity: 5 }, a.cookie);
    expect(ok.cart.lines).toHaveLength(1);
    expect(ok.cart.lines[0]!.quantity).toBe(20);
  });

  it('refuses the line past the line limit', async () => {
    const other = await makeItem(env);
    await setting('cart.max_lines', 1);
    try {
      const a = await added(env, { variantId: item.variantId, quantity: 1 });
      const res = await addLine(env, { variantId: other.variantId, quantity: 1 }, a.cookie);
      expect(res.res.status).toBe(422);
      expect(await codes(res.res)).toEqual(['too-many-lines']);
    } finally {
      await setting('cart.max_lines', 50);
    }
  });
});

describe('revalidation on every read', () => {
  it('reports price, stock and visibility changes per line', async () => {
    const p = await makeItem(env, 5);
    const a = await added(env, { variantId: p.variantId, quantity: 5 });
    await db()
      .update(productVariants)
      .set({ priceMinor: p.priceMinor + 100, compareAtMinor: null })
      .where(eq(productVariants.id, p.variantId));
    expect((await readCart(env, a.cookie)).subtotal.amountMinor).toBe(5 * (p.priceMinor + 100));

    const lineId = a.cart.lines[0]!.id;
    const over = await patchLine(env, lineId, { quantity: 6 }, a.cookie);
    expect(over.status).toBe(422);
    expect(await codes(over)).toEqual(['insufficient-stock']);
    expect((await readCart(env, a.cookie)).lines[0]!.quantity).toBe(5);

    await db()
      .update(products)
      .set({ status: 'draft', publishedAt: null })
      .where(eq(products.id, p.productId));
    const cart = await readCart(env, a.cookie);
    expect(cart.lines[0]).toMatchObject({ name: null, unitPrice: null });
    expect(cart.lines[0]!.issues).toEqual([{ code: 'unavailable' }]);
    expect(cart.subtotal.amountMinor).toBe(0);
    expect((await addLine(env, { variantId: p.variantId, quantity: 1 })).res.status).toBe(422);
  });
});

describe('gift box lines', () => {
  it('derives stock from the box parts and shares it with loose lines', async () => {
    const part = await makeItem(env, 5);
    const box = await makeGiftBox(env, await makePackaging(env), part.variantId, 2);
    const a = await added(env, { variantId: box.variantId, quantity: 2 });
    expect(a.cart.lines[0]).toMatchObject({ type: 'gift_box', quantity: 2, issues: [] });

    // 4 in the boxes + 2 loose > 5 in stock.
    const over = await addLine(env, { variantId: part.variantId, quantity: 2 }, a.cookie);
    expect(over.res.status).toBe(422);
    expect(await codes(over.res)).toEqual(['insufficient-stock']);

    await db()
      .update(products)
      .set({ status: 'draft', publishedAt: null })
      .where(eq(products.id, part.productId));
    const hidden = await readCart(env, a.cookie);
    expect(hidden.lines[0]!.issues).toEqual([{ code: 'out-of-stock', available: 0 }]);
    expect(hidden.subtotal.amountMinor).toBe(0);
  });
});

describe('custom box lines', () => {
  it('prices the box from the database and counts shared stock across lines', async () => {
    const child = await makeItem(env, 3);
    const packagingId = await makePackaging(env);
    const box = {
      type: 'custom_box',
      packagingId,
      items: [{ variantId: child.variantId, quantity: 2 }],
    };
    const a = await added(env, { ...box, giftMessage: 'Ad gunun mubarek' });
    expect(a.cart.lines[0]).toMatchObject({ type: 'custom_box', quantity: 1, issues: [] });
    expect(a.cart.lines[0]!.unitPrice?.amountMinor).toBe(500 + 2 * child.priceMinor);

    // 2 in the box + 2 loose > 3 in stock.
    const over = await addLine(env, { variantId: child.variantId, quantity: 2 }, a.cookie);
    expect(over.res.status).toBe(422);
    expect(await codes(over.res)).toEqual(['insufficient-stock']);
  });

  it('rejects an over-capacity or unknown composition with builder codes', async () => {
    const packagingId = await makePackaging(env, 20, 1);
    const res = await addLine(env, {
      type: 'custom_box',
      packagingId,
      items: [{ variantId: item.variantId, quantity: 2 }],
    });
    expect(res.res.status).toBe(422);
    expect(await codes(res.res)).toEqual(['over-capacity']);
    const unknown = await addLine(env, {
      type: 'custom_box',
      packagingId,
      items: [{ variantId: crypto.randomUUID(), quantity: 1 }],
    });
    expect(unknown.res.status).toBe(422);
  });
});

describe('login merge (VC-M5-05)', () => {
  const login = async (email: string, cookie: string) => {
    const res = await env.customers.routes.login(
      customerRequest('/api/v1/auth/login', {
        body: { email, password: CUSTOMER_PASSWORD },
        cookie,
      }),
    );
    expect(res.status).toBe(200);
    return res.headers.getSetCookie();
  };

  it('sums and caps quantities, then invalidates the guest token', async () => {
    const other = await makeItem(env);
    const customer = await signedInCustomer(env.customers);
    await added(env, { variantId: item.variantId, quantity: 15 }, customer.cookie);
    const guest = await added(env, { variantId: item.variantId, quantity: 10 });
    await added(env, { variantId: other.variantId, quantity: 2 }, guest.cookie);

    const cookies = await login(customer.email, guest.cookie);
    expect(cookies).toContainEqual(expect.stringMatching(/^__Host-mg_cart=; Max-Age=0/));
    const session = cookies[0]!.split(';', 1)[0]!;
    const merged = await readCart(env, session);
    expect(merged.lines.map((l) => l.quantity)).toEqual([20, 2]);
    expect((await readCart(env, guest.cookie)).lines).toEqual([]);
  });

  it('keeps each customer on their own cart', async () => {
    const a = await signedInCustomer(env.customers);
    const b = await signedInCustomer(env.customers);
    const bCart = await added(env, { variantId: item.variantId, quantity: 1 }, b.cookie);
    const bLine = bCart.cart.lines[0]!.id;
    expect((await patchLine(env, bLine, { quantity: 2 }, a.cookie)).status).toBe(404);
    expect((await deleteLine(env, bLine, a.cookie)).status).toBe(404);
    expect((await readCart(env, b.cookie)).lines).toHaveLength(1);
  });
});

describe('login merge of custom boxes and strict nested bodies (SEC-63, SEC-67)', () => {
  it('rejects money fields on patch and on box children', async () => {
    const a = await added(env, { variantId: item.variantId, quantity: 1 });
    const patched = await patchLine(
      env,
      a.cart.lines[0]!.id,
      { quantity: 2, unitPriceMinor: 1 },
      a.cookie,
    );
    expect(patched.status).toBe(422);
    const boxed = await addLine(env, {
      type: 'custom_box',
      packagingId: await makePackaging(env),
      items: [{ variantId: item.variantId, quantity: 1, priceMinor: 1 }],
    });
    expect(boxed.res.status).toBe(422);
  });

  it('keeps the box children when the guest line moves to the customer cart', async () => {
    const child = await makeItem(env);
    const customer = await signedInCustomer(env.customers);
    const guest = await added(env, {
      type: 'custom_box',
      packagingId: await makePackaging(env),
      items: [{ variantId: child.variantId, quantity: 2 }],
    });
    const res = await env.customers.routes.login(
      customerRequest('/api/v1/auth/login', {
        body: { email: customer.email, password: CUSTOMER_PASSWORD },
        cookie: guest.cookie,
      }),
    );
    expect(res.status).toBe(200);
    const session = res.headers.getSetCookie()[0]!.split(';', 1)[0]!;
    const merged = await readCart(env, session);
    expect(merged.lines).toMatchObject([{ type: 'custom_box', quantity: 1, issues: [] }]);
    expect(merged.subtotal.amountMinor).toBe(500 + 2 * child.priceMinor);
  });
});
