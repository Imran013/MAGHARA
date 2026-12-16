// Typed calls for `/api/v1/admin/delivery/**`. Zones, methods and rates carry `If-Match`; pickup
// points have no version (last write wins). Response shapes mirror `server/delivery/admin.ts`
// (the contracts file only describes request bodies).
import type { DELIVERY_METHOD_TYPES, DELIVERY_STATUSES } from '@/contracts/delivery';
import { adminFetch, type AdminResult } from '../admin-api';

export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export type MethodType = (typeof DELIVERY_METHOD_TYPES)[number];

export interface Zone {
  id: string;
  version: number;
  status: DeliveryStatus;
  translations: { az: { name: string } | null; en: { name: string } | null };
  areas: { city: string; district: string | null }[];
}
export interface MethodText {
  name: string;
  description: string | null;
  leadTime: string | null;
}
export interface Method {
  id: string;
  version: number;
  code: string;
  type: MethodType;
  status: DeliveryStatus;
  translations: { az: MethodText | null; en: MethodText | null };
}
export interface Rate {
  id: string;
  version: number;
  methodId: string;
  zoneId: string;
  priceMinor: number;
  freeOverMinor: number | null;
}
export interface PointText {
  name: string;
  address: string | null;
  hours: string | null;
}
export interface PickupPoint {
  id: string;
  methodId: string;
  status: DeliveryStatus;
  translations: { az: PointText | null; en: PointText | null };
}

export interface Records {
  zone: Zone;
  method: Method;
  rate: Rate;
  point: PickupPoint;
}
export type Kind = keyof Records;

export interface ListOf<K extends Kind> {
  items: Records[K][];
}

const BASE = '/api/v1/admin/delivery';
export const PATHS: Record<Kind, string> = {
  zone: `${BASE}/zones`,
  method: `${BASE}/methods`,
  rate: `${BASE}/rates`,
  point: `${BASE}/pickup-points`,
};

type Versioned = { id: string; version?: number };

export function getRecord<K extends Kind>(kind: K, id: string): Promise<AdminResult<Records[K]>> {
  return adminFetch<Records[K]>('GET', `${PATHS[kind]}/${id}`);
}
export function createRecord<K extends Kind>(
  kind: K,
  body: object,
): Promise<AdminResult<Records[K]>> {
  return adminFetch<Records[K]>('POST', PATHS[kind], { body });
}
export function patchRecord<K extends Kind>(
  kind: K,
  row: Versioned,
  body: object,
): Promise<AdminResult<Records[K]>> {
  return adminFetch<Records[K]>('PATCH', `${PATHS[kind]}/${row.id}`, {
    body,
    ...(row.version === undefined ? {} : { ifMatch: row.version }),
  });
}
export function deleteRate(row: Rate): Promise<AdminResult<null>> {
  return adminFetch<null>('DELETE', `${PATHS.rate}/${row.id}`, { ifMatch: row.version });
}
