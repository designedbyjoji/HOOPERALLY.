/**
 * 上次登入的帳號: the last account used on this device, so the login page can offer it again after
 * a full sign-out. Only what the card shows plus which login it uses; nothing that signs anyone in.
 */
import type { AuthProvider, User } from '../types'

const KEY = 'hooperally.lastAccount'

export interface LastAccount {
  id: string
  handle: string
  displayName: string
  avatarUrl?: string
  avatarHue: number
  provider: AuthProvider
}

export function rememberLastAccount(u: User): void {
  const v: LastAccount = { id: u.id, handle: u.handle, displayName: u.displayName, avatarUrl: u.avatarUrl, avatarHue: u.avatarHue, provider: u.provider }
  try {
    localStorage.setItem(KEY, JSON.stringify(v))
  } catch {
    /* storage full or blocked: the card just won't show */
  }
}

export function lastAccount(): LastAccount | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null') as LastAccount | null
    return v && v.id && v.handle && v.provider ? v : null
  } catch {
    return null
  }
}

export function forgetLastAccount(): void {
  localStorage.removeItem(KEY)
}
