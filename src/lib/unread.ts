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
  const seen = read(meId) ?? {}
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
export function useSeen(meId: string): Seen | null {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(keyFor(meId)))
  if (raw === null) return null
  try {
    return JSON.parse(raw) as Seen
  } catch {
    return {}
  }
}

/** Read once, e.g. to remember where the unread messages started when a thread was opened. */
export function seenAt(meId: string, threadKey: string): number | null {
  const seen = read(meId)
  return seen ? (seen[threadKey] ?? 0) : null
}
