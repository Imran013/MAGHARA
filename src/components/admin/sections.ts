// Admin sections reachable from the shell rail and the dashboard shortcuts. Permission codes only
// decide what is shown; the API enforces them again.

export interface AdminSection {
  href: string;
  /** Key under `admin` for the section name. */
  label:
    | 'navUsers'
    | 'navRoles'
    | 'navAudit'
    | 'navCategories'
    | 'navBrands'
    | 'navAttributes'
    | 'navProducts'
    | 'navPackaging'
    | 'navGiftBoxes'
    | 'navDiscovery'
    | 'navInventory'
    | 'navDelivery'
    | 'navPayments'
    | 'navOrders'
    | 'navCustomers'
    | 'navPromotions'
    | 'navPages'
    | 'navHomeBlocks'
    | 'navMenus'
    | 'navSettings';
  /** Key under `admin.home.cards` for the one-line description on the dashboard. */
  hint:
    | 'users'
    | 'roles'
    | 'audit'
    | 'categories'
    | 'brands'
    | 'attributes'
    | 'products'
    | 'packaging'
    | 'giftBoxes'
    | 'discovery'
    | 'inventory'
    | 'delivery'
    | 'payments'
    | 'orders'
    | 'customers'
    | 'promotions'
    | 'pages'
    | 'homeBlocks'
    | 'menus'
    | 'settings';
  permission: string;
  /** Rail group; items without one sit at the top level. */
  group?: 'catalog';
}

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { href: '/admin/istifadeciler', label: 'navUsers', hint: 'users', permission: 'staff.read' },
  { href: '/admin/rollar', label: 'navRoles', hint: 'roles', permission: 'staff.read' },
  {
    href: '/admin/mehsullar',
    label: 'navProducts',
    hint: 'products',
    permission: 'catalog.read',
    group: 'catalog',
  },
  {
    href: '/admin/kateqoriyalar',
    label: 'navCategories',
    hint: 'categories',
    permission: 'catalog.read',
    group: 'catalog',
  },
  {
    href: '/admin/brendler',
    label: 'navBrands',
    hint: 'brands',
    permission: 'catalog.read',
    group: 'catalog',
  },
  {
    href: '/admin/atributlar',
    label: 'navAttributes',
    hint: 'attributes',
    permission: 'catalog.read',
    group: 'catalog',
  },
  {
    href: '/admin/qablasdirma',
    label: 'navPackaging',
    hint: 'packaging',
    permission: 'catalog.read',
    group: 'catalog',
  },
  {
    href: '/admin/hediyye-qutulari',
    label: 'navGiftBoxes',
    hint: 'giftBoxes',
    permission: 'catalog.read',
    group: 'catalog',
  },
  {
    href: '/admin/hediyye-tap',
    label: 'navDiscovery',
    hint: 'discovery',
    permission: 'catalog.read',
    group: 'catalog',
  },
  {
    href: '/admin/stok',
    label: 'navInventory',
    hint: 'inventory',
    permission: 'inventory.read',
    group: 'catalog',
  },
  {
    href: '/admin/catdirilma',
    label: 'navDelivery',
    hint: 'delivery',
    permission: 'delivery.read',
  },
  {
    href: '/admin/siferisler',
    label: 'navOrders',
    hint: 'orders',
    permission: 'orders.read',
  },
  {
    href: '/admin/musteriler',
    label: 'navCustomers',
    hint: 'customers',
    permission: 'customers.read',
  },
  {
    href: '/admin/promosiyalar',
    label: 'navPromotions',
    hint: 'promotions',
    permission: 'promotions.read',
  },
  {
    href: '/admin/odenisler',
    label: 'navPayments',
    hint: 'payments',
    permission: 'payments.read',
  },
  { href: '/admin/sehifeler', label: 'navPages', hint: 'pages', permission: 'content.write' },
  {
    href: '/admin/ana-sehife',
    label: 'navHomeBlocks',
    hint: 'homeBlocks',
    permission: 'content.write',
  },
  { href: '/admin/naviqasiya', label: 'navMenus', hint: 'menus', permission: 'content.write' },
  { href: '/admin/ayarlar', label: 'navSettings', hint: 'settings', permission: 'settings.read' },
  { href: '/admin/audit', label: 'navAudit', hint: 'audit', permission: 'audit.read' },
];
