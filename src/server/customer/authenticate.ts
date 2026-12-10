import 'server-only';
import type { CustomerPrincipal, Db } from '../context';
import { AppError } from '../shared';
import { readCustomerCookie } from './cookie';
import { loadCustomerPrincipal } from './sessions';

/** The customer authentication check used by `defineRoute`. Default deny: any failure is a 401. */
export async function authenticateCustomer(
  db: Db,
  cookieHeader: string | null,
  now: Date,
): Promise<CustomerPrincipal> {
  const token = readCustomerCookie(cookieHeader);
  const principal = token === undefined ? null : await loadCustomerPrincipal(db, token, now);
  if (!principal) throw new AppError('unauthenticated', 'Authentication required.');
  return principal;
}
