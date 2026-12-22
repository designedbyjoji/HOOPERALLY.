/**
 * 多帳號: every account signed in on this device, kept by the server in the session cookie
 * (api/_lib/session.ts). Long press on the avatar in the menu opens the switcher (AccountSwitcher).
 */
import { apiUrl } from './native'

export interface DeviceAccount {
  id: string
  handle: string
  displayName: string
  avatarUrl?: string
  avatarHue: number
  /** Newest message received / sent per chat, for the unread count (lib/unread.ts). */
  incoming: Record<string, number>
  sent: Record<string, number>
}

export async function fetchAccounts(): Promise<{ active: string | null; accounts: DeviceAccount[] }> {
  const res = await fetch(apiUrl('/api/auth/accounts'), { credentials: 'same-origin' })
  if (!res.ok) throw new Error('讀取帳號失敗，請稍後再試')
  return (await res.json()) as { active: string | null; accounts: DeviceAccount[] }
}

/** Make another remembered account the active one, or (null) step out of the active one to add another. */
export async function postSwitch(userId: string | null): Promise<void> {
  const res = await fetch(apiUrl('/api/auth/switch'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ userId }),
  }).catch(() => null)
  const data = (await res?.json().catch(() => ({}))) as { ok?: boolean; error?: string }
  if (!res?.ok || !data?.ok) throw new Error(data?.error || (res ? '切換帳號失敗，請稍後再試' : '無法連線，請檢查網路後再試'))
}

/**
 * The last list fetched, for the switcher to open complete at once instead of growing as it loads.
 * prefetchAccounts() starts a fetch when the finger goes down, so it is in by the time the long press is.
 */
let pending: Promise<DeviceAccount[]> | null = null

export function prefetchAccounts(): Promise<DeviceAccount[]> {
  const p = fetchAccounts().then(
    (r) => r.accounts,
    () => [] as DeviceAccount[],
  )
  pending = p
  return p
}

/** The list from the newest prefetch (waiting for it if it is still loading), or a fresh fetch. */
export function accountsForSwitcher(): Promise<DeviceAccount[]> {
  return pending ?? prefetchAccounts()
}
