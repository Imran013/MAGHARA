// Admin sections reachable from the shell rail and the dashboard shortcuts. Permission codes only
// decide what is shown; the API enforces them again.

export interface AdminSection {
  href: string;
  /** Key under `admin` for the section name. */
  label: 'navUsers' | 'navRoles' | 'navAudit';
  /** Key under `admin.home.cards` for the one-line description on the dashboard. */
  hint: 'users' | 'roles' | 'audit';
  permission: string;
}

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { href: '/admin/istifadeciler', label: 'navUsers', hint: 'users', permission: 'staff.read' },
  { href: '/admin/rollar', label: 'navRoles', hint: 'roles', permission: 'staff.read' },
  { href: '/admin/audit', label: 'navAudit', hint: 'audit', permission: 'audit.read' },
];
