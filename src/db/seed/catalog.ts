/**
 * Staff permission catalog and system roles: the code-side source of truth (api-contracts.md section 4).
 * Migration 0003 inserts exactly these rows; tests/integration/db/identity.test.ts fails if the table and this
 * file ever differ. Adding a permission = a new migration + an entry here. Owner has no permission rows (G-9).
 */
export const PERMISSION_CATALOG = [
  ['catalog.read', 'View products, categories and attributes'],
  ['catalog.write', 'Create and edit catalog entities'],
  ['catalog.publish', 'Publish and unpublish catalog entities'],
  ['media.write', 'Upload and manage media assets'],
  ['inventory.read', 'View stock levels and movements'],
  ['inventory.adjust', 'Adjust stock'],
  ['boxes.write', 'Manage gift box compositions and packaging'],
  ['discovery.write', 'Manage discovery flows'],
  ['orders.read', 'View orders'],
  ['orders.update', 'Update order status and details'],
  ['orders.cancel', 'Cancel orders'],
  ['payments.read', 'View payments'],
  ['payments.refund', 'Issue refunds'],
  ['delivery.read', 'View delivery zones, methods and shipments'],
  ['delivery.write', 'Manage delivery configuration and shipments'],
  ['customers.read', 'View customers'],
  ['customers.write', 'Edit and disable customers'],
  ['customers.export', 'Export customer data'],
  ['promotions.read', 'View promotions and coupons'],
  ['promotions.write', 'Manage promotions and coupons'],
  ['content.write', 'Manage pages, homepage blocks and navigation'],
  ['settings.read', 'View store settings'],
  ['settings.write', 'Change store settings'],
  ['analytics.read', 'View analytics'],
  ['analytics.export', 'Export analytics data'],
  ['staff.read', 'View staff users and roles'],
  ['staff.manage', 'Invite, edit and disable staff; manage roles'],
  ['audit.read', 'View the audit log'],
] as const satisfies readonly (readonly [string, string])[];

export type PermissionCode = (typeof PERMISSION_CATALOG)[number][0];

export const PERMISSION_CODES: readonly PermissionCode[] = PERMISSION_CATALOG.map(([code]) => code);

export interface SystemRole {
  readonly name: string;
  readonly description: string;
  readonly isOwner: boolean;
  /** Empty for Owner: its permissions are resolved in code from the whole catalog. */
  readonly permissions: readonly PermissionCode[];
}

/** Q-10 defaults, editable by staff.manage except Owner (ADR-018). */
export const SYSTEM_ROLES: readonly SystemRole[] = [
  {
    name: 'Owner',
    description: 'Full access; permissions are resolved in code and cannot be edited.',
    isOwner: true,
    permissions: [],
  },
  {
    name: 'Manager',
    description: 'All permissions except staff management and settings changes.',
    isOwner: false,
    permissions: PERMISSION_CODES.filter((c) => c !== 'staff.manage' && c !== 'settings.write'),
  },
  {
    name: 'Catalog editor',
    description: 'Catalog, media, gift boxes, discovery, inventory and content.',
    isOwner: false,
    permissions: [
      'catalog.read',
      'catalog.write',
      'catalog.publish',
      'media.write',
      'boxes.write',
      'discovery.write',
      'inventory.read',
      'inventory.adjust',
      'content.write',
    ],
  },
  {
    name: 'Order operator',
    description: 'Orders, payments (read), delivery and customer lookup.',
    isOwner: false,
    permissions: [
      'orders.read',
      'orders.update',
      'orders.cancel',
      'payments.read',
      'delivery.read',
      'delivery.write',
      'customers.read',
      'inventory.read',
    ],
  },
  {
    name: 'Support',
    description: 'Read-only access to orders, payments, delivery and customers.',
    isOwner: false,
    permissions: ['orders.read', 'payments.read', 'delivery.read', 'customers.read'],
  },
];
