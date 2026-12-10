/** Permission check for admin UI. The server remains the authority; this only decides what to show. */
export function hasPermission(
  permissions: readonly string[],
  required: string | undefined,
): boolean {
  return required === undefined || permissions.includes(required);
}
