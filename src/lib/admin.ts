/**
 * Accounts that see 管理後台 (/admin). Only hides the entry and page: the numbers come from
 * /api/admin, which checks its own list on the server (api/admin.ts). Keep the two in step.
 * They also get the HPRL. label by the name on their profile (PlayerCard in pages/Profile.tsx).
 */
const ADMIN_IDS = ['u-8a74f6d60b75', 'u-71af8fc6e03d']

export const isAdmin = (userId: string) => ADMIN_IDS.includes(userId)
