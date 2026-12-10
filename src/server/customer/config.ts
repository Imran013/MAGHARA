import 'server-only';
import { decodeSecretKey, getConfig } from '../config';
import type { CustomerAuthConfig } from './service';

/** Customer-auth key material from validated config. */
export function getCustomerAuthConfig(): CustomerAuthConfig {
  return { hmacKey: decodeSecretKey(getConfig().LOG_HMAC_KEY) ?? undefined };
}
