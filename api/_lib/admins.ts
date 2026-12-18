/**
 * Accounts that may use /api/admin (管理後台) and receive 用戶回饋 notifications.
 * ADMIN_USER_IDS (comma-separated user ids) if set, else the owner's accounts.
 * The app hides the entry with its own copy of the list: src/lib/admin.ts. Keep the two in step.
 */
const DEFAULT_ADMINS = ['u-8a74f6d60b75', 'u-71af8fc6e03d']

export function admins(): string[] {
  const env = process.env.ADMIN_USER_IDS?.split(',').map((s) => s.trim()).filter(Boolean)
  return env?.length ? env : DEFAULT_ADMINS
}
