/**
 * Unread chats, remembered per device: for each thread, the time of the newest message the
 * user has seen. The server keeps no read receipts.
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { DB } from '../types'

const EVENT = 'hooperally:seen'
const keyFor = (meId: string) => `hooperally.seen.${meId}`

type Seen = Record<string, number>

function read(meId: string): Seen | null {
  try {
    const raw = localStorage.getItem(keyFor(meId))
    return raw ? (JSON.parse(raw) as Seen) : null
  } catch {
    return null
  }
}

function write(meId: string, seen: Seen) {
  localStorage.setItem(keyFor(meId), JSON.stringify(seen))
  window.dispatchEvent(new Event(EVENT))
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}

/** Newest message from the other person, per thread the user is in. */
function latestIncoming(db: DB, meId: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const m of db.messages) {
    if (m.fromId === meId || !m.threadKey.split('|').includes(meId)) continue
    out.set(m.threadKey, Math.max(out.get(m.threadKey) ?? 0, m.at))
  }
  return out
}

/**
 * Newest message the user sent, per thread. Replying (from any device) means they had read
 * everything before it, so it counts as seen here too: the server keeps no read receipts, but
 * it does sync the messages themselves.
 */
function latestSent(db: DB, meId: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const m of db.messages) {
    if (m.fromId !== meId) continue
    out.set(m.threadKey, Math.max(out.get(m.threadKey) ?? 0, m.at))
  }
  return out
}

/** This device's seen times, raised to each thread's last reply. */
function withReplies(db: DB, meId: string, seen: Seen): Seen {
  const out = { ...seen }
  for (const [key, at] of latestSent(db, meId)) out[key] = Math.max(out[key] ?? 0, at)
  return out
}

/** Number of threads with a message the user has not opened yet. */
export function useUnreadCount(db: DB, meId: string): number {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(keyFor(meId)))
  const latest = latestIncoming(db, meId)

  // First time on this device: count what is already there as read, so the badge starts at 0.
  useEffect(() => {
    if (raw === null) write(meId, Object.fromEntries(latest))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, meId])

  if (raw === null) return 0
  const seen = withReplies(db, meId, read(meId) ?? {})
  let n = 0
  for (const [key, at] of latest) if (at > (seen[key] ?? 0)) n++
  return n
}

/** Call while a thread is open. */
export function markThreadSeen(meId: string, threadKey: string, at: number) {
  const seen = read(meId) ?? {}
  if ((seen[threadKey] ?? 0) >= at) return
  write(meId, { ...seen, [threadKey]: at })
}

/**
 * When the user last saw each thread (newest message time), or null on a device that has never
 * tracked it yet (then everything counts as read).
 */
export function useSeen(db: DB, meId: string): Seen | null {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(keyFor(meId)))
  if (raw === null) return null
  let seen: Seen = {}
  try {
    seen = JSON.parse(raw) as Seen
  } catch {
    // unreadable: start over
  }
  return withReplies(db, meId, seen)
}

/** Read once, e.g. to remember where the unread messages started when a thread was opened. */
export function seenAt(db: DB, meId: string, threadKey: string): number | null {
  const seen = read(meId)
  return seen ? (withReplies(db, meId, seen)[threadKey] ?? 0) : null
}

/**
 * Unread chats of an account that is not the one on screen (the account switcher), from the newest
 * message it received and sent per chat (api/_lib/auth/accounts.ts) and this device's read times.
 */
export function unreadOf(meId: string, incoming: Record<string, number>, sent: Record<string, number>): number {
  const seen = read(meId)
  if (!seen) return 0
  let n = 0
  for (const [key, at] of Object.entries(incoming)) if (at > Math.max(seen[key] ?? 0, sent[key] ?? 0)) n++
  return n
}
