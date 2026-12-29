/**
 * Unread chats, remembered per device: for each thread, the time of the newest message the
 * user has seen. The server keeps no read receipts.
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { DB } from '../types'

const EVENT = 'hooperally:seen'
const keyFor = (meId: string) => `hooperally.seen.${meId}`
/** 標示為未讀: threads marked unread by hand, until they're opened (per device, like the rest). */
const markKey = (meId: string) => `hooperally.unreadMark.${meId}`

function readMarks(meId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(markKey(meId)) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function writeMarks(meId: string, keys: string[]) {
  localStorage.setItem(markKey(meId), JSON.stringify(keys))
  window.dispatchEvent(new Event(EVENT))
}

/** 標示為未讀 / 標示為已讀 from the chat list. Read also counts everything in it as seen. */
export function setThreadUnread(meId: string, threadKey: string, unread: boolean, lastAt: number) {
  const marks = readMarks(meId).filter((k) => k !== threadKey)
  if (unread) marks.push(threadKey)
  writeMarks(meId, marks)
  if (!unread) markThreadSeen(meId, threadKey, lastAt)
}

/** Both of this device's records, as one snapshot: a change to either re-renders. */
const snapshot = (meId: string) => `${localStorage.getItem(keyFor(meId))}|${localStorage.getItem(markKey(meId))}`
const hasSeen = (meId: string) => localStorage.getItem(keyFor(meId)) !== null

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

/** Number of threads with a message the user has not opened yet (靜音 ones aside), or marked unread. */
export function useUnreadCount(db: DB, meId: string): number {
  useSyncExternalStore(subscribe, () => snapshot(meId))
  const started = hasSeen(meId)
  const latest = latestIncoming(db, meId)

  // First time on this device: count what is already there as read, so the badge starts at 0.
  useEffect(() => {
    if (!started) write(meId, Object.fromEntries(latest))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, meId])

  if (!started) return 0
  const seen = withMarks(db, meId, withReplies(db, meId, read(meId) ?? {}))
  const muted = new Set((db.threadSettings ?? []).filter((t) => t.muted).map((t) => t.otherId))
  const keys = new Set([...latest.keys(), ...readMarks(meId)])
  let n = 0
  for (const key of keys) {
    const other = key.split('|').find((id) => id !== meId)
    if (other && muted.has(other)) continue
    if ((latest.get(key) ?? 0) > (seen[key] ?? 0)) n++
  }
  return n
}

/** Marked unread (and still in the list): its seen time below anything, so it shows as unread. */
function withMarks(db: DB, meId: string, seen: Seen): Seen {
  const out = { ...seen }
  for (const key of readMarks(meId)) if (db.messages.some((m) => m.threadKey === key)) out[key] = -1
  return out
}

/** Call while a thread is open. */
export function markThreadSeen(meId: string, threadKey: string, at: number) {
  const marks = readMarks(meId)
  if (marks.includes(threadKey)) writeMarks(meId, marks.filter((k) => k !== threadKey))
  const seen = read(meId) ?? {}
  if ((seen[threadKey] ?? 0) >= at) return
  write(meId, { ...seen, [threadKey]: at })
}

/**
 * When the user last saw each thread (newest message time), or null on a device that has never
 * tracked it yet (then everything counts as read).
 */
export function useSeen(db: DB, meId: string): Seen | null {
  useSyncExternalStore(subscribe, () => snapshot(meId))
  if (!hasSeen(meId)) return null
  return withMarks(db, meId, withReplies(db, meId, read(meId) ?? {}))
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
