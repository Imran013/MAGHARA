import 'server-only';
import { decodeSecretKey, getConfig } from '../config';
import type { StaffAuthConfig } from './service';

let cached: StaffAuthConfig | undefined;

/** Staff-auth key material from validated config (`TOTP_ENC_KEY` is exactly 32 bytes of hex). */
export function getStaffAuthConfig(): StaffAuthConfig {
  if (!cached) {
    const c = getConfig();
    const key = decodeSecretKey(c.TOTP_ENC_KEY);
    if (key === null || key.length !== 32) throw new Error('TOTP_ENC_KEY must decode to 32 bytes');
    cached = {
      totp: { id: c.TOTP_KEY_ID, key },
      hmacKey: decodeSecretKey(c.LOG_HMAC_KEY) ?? undefined,
    };
  }
  return cached;
}
