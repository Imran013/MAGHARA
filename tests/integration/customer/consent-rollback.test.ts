import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { writeAudit } from '@/server/audit';
import { consentRecord, customers } from '@/db/schema';
import {
  createCustomerEnv,
  customerEmail,
  customerRequest,
  registerBodyFor,
  type CustomerEnv,
} from '../../helpers/customer';

/** The consent rows share the registration transaction: a late failure leaves none of them. */
vi.mock('@/server/audit', async (importOriginal) => {
  const original = await importOriginal<{ writeAudit: typeof writeAudit }>();
  return {
    ...original,
    writeAudit: vi.fn(async (...args: Parameters<typeof original.writeAudit>) => {
      if (args[1].action === 'auth.customer.registered') throw new Error('audit store down');
      return original.writeAudit(...args);
    }),
  };
});

let env: CustomerEnv;
beforeAll(async () => {
  env = await createCustomerEnv();
});
afterAll(async () => {
  await env.close();
});

it('rolls back the customer and its consent rows when a later step fails', async () => {
  const email = customerEmail();
  const res = await env.routes.register(
    customerRequest('/api/v1/auth/register', {
      body: registerBodyFor(email, { marketingConsent: true }),
    }),
  );
  expect(res.status).toBe(500);
  expect(
    await env.handle.db.select().from(customers).where(eq(customers.email, email)),
  ).toHaveLength(0);
  expect(await env.handle.db.select().from(consentRecord)).toHaveLength(0);
});
