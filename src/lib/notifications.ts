/**
 * 通知: what happened to the user, worked out from the state the app already has (no table of its own):
 * - someone sent a friend request (still pending)
 * - someone accepted the user's friend request
 * - a host sent a game to the user in chat (邀請加入球局)
 * - someone joined a game the user hosts
 * - an admin reviewed one of the user's 賽事刊登: 刊登成功, 退回修改 (with the 修改建議), or 下架
 * - a game the user is in changed day, time or place (球局異動), or was cancelled: kept by the server (db.gameNotices),
 *   as a cancelled game leaves nothing else behind
 * - 球局評分: a game the user played in (with someone else) ended 30 minutes ago or more, in the last 7 days, and
 *   they haven't rated or closed it yet (gone once they do, like a friend request once accepted)
 * Whether they were seen is remembered per device, as the newest time the user has looked at the list
 * (the server keeps no read receipts, like chats: src/lib/unread.ts). 刪除 (swipe left) hides one, on this
 * device too: nothing is stored for a notification, so there is nothing to delete on the server.
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { DB, Game, GameNotice, MyEventListing, User } from '../types'
import { userOf } from './selectors'
import { gameEnd } from './utils'

export type Notification =
  | { kind: 'friend'; id: string; at: number; user: User }
  | { kind: 'accepted'; id: string; at: number; user: User }
  | { kind: 'invite'; id: string; at: number; user: User; game: Game }
  | { kind: 'joined'; id: string; at: number; user: User; game: Game }
  | { kind: 'event'; id: string; at: number; event: MyEventListing }
  | { kind: 'game'; id: string; at: number; notice: GameNotice }
  | { kind: 'rate'; id: string; at: number; game: Game }

/** 球局評分: in 通知 from this long after the game ends (as the push, api/action.ts RATE_PUSH_AFTER_S)… */
const RATE_AFTER_MS = 30 * 60_000
/** …until this long after it (as RatingPrompts' RATE_WITHIN_MS). */
const RATE_WITHIN_MS = 7 * 86_400_000

/** Older ones drop off the list. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000
const MAX = 60

export function notificationsOf(db: DB, meId: string, now = Date.now()): Notification[] {
  const out: Notification[] = []
  for (const f of db.friendships) {
    if (f.status === 'pending' && f.to === meId) {
      const user = userOf(db, f.from)
      if (user) out.push({ kind: 'friend', id: `f:${f.key}`, at: f.at ?? 0, user })
    } else if (f.status === 'accepted' && f.from === meId && f.acceptedAt) {
      const user = userOf(db, f.to)
      if (user) out.push({ kind: 'accepted', id: `a:${f.key}`, at: f.acceptedAt, user })
    }
  }
  for (const m of db.messages) {
    if (m.kind !== 'game' || m.fromId === meId || !m.threadKey.split('|').includes(meId)) continue
    const game = db.games.find((g) => g.id === m.gameId)
    // only the host's own game: someone sharing another host's game is a chat message, not an invite
    if (!game || game.hostId !== m.fromId) continue
    const user = userOf(db, m.fromId)
    if (user) out.push({ kind: 'invite', id: `m:${m.id}`, at: m.at, user, game })
  }
  for (const game of db.games) {
    if (game.hostId !== meId || !game.joinedAt) continue
    game.playerIds.forEach((pid, i) => {
      if (pid === meId) return
      const user = userOf(db, pid)
      const at = game.joinedAt?.[i]
      if (user && at) out.push({ kind: 'joined', id: `j:${game.id}:${pid}`, at, user, game })
    })
  }
  for (const event of db.myEvents ?? []) {
    if (event.status === 'pending' || !event.reviewedAt) continue
    out.push({ kind: 'event', id: `e:${event.id}:${event.status}`, at: event.reviewedAt, event })
  }
  for (const notice of db.gameNotices ?? []) out.push({ kind: 'game', id: `g:${notice.id}`, at: notice.at, notice })
  if (db.ratedGames) {
    for (const game of db.games) {
      if (!game.playerIds.includes(meId) || game.playerIds.length < 2 || db.ratedGames.includes(game.id)) continue
      const at = gameEnd(game).getTime() + RATE_AFTER_MS
      if (at <= now && now - at < RATE_WITHIN_MS) out.push({ kind: 'rate', id: `r:${game.id}`, at, game })
    }
  }
  const gone = deletedOf(meId)
  return out
    .filter((n) => (n.kind === 'friend' || now - n.at < KEEP_MS) && !gone.has(n.id))
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX)
}

/* ---------- seen, per device ---------- */

const EVENT = 'hooperally:noti-seen'
const keyFor = (meId: string) => `hooperally.notiSeen.${meId}`

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}

function write(meId: string, at: number) {
  localStorage.setItem(keyFor(meId), String(at))
  window.dispatchEvent(new Event(EVENT))
}

/** When the user last looked at 通知 on this device, or null if never (then everything counts as seen). */
export function notiSeenAt(meId: string): number | null {
  const raw = localStorage.getItem(keyFor(meId))
  return raw === null ? null : Number(raw) || 0
}

/** Call while 通知 is open. */
export function markNotificationsSeen(meId: string, at: number) {
  if ((notiSeenAt(meId) ?? 0) >= at) return
  write(meId, at)
}

/* ---------- deleted, per device ---------- */

const deletedKey = (meId: string) => `hooperally.notiDeleted.${meId}`

/** Ids of the notifications deleted on this device, with when they happened (to forget them once they'd have dropped off anyway). */
function readDeleted(meId: string): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(deletedKey(meId)) ?? '{}') as unknown
    return v && typeof v === 'object' ? (v as Record<string, number>) : {}
  } catch {
    return {}
  }
}

function deletedOf(meId: string): Set<string> {
  return new Set(Object.keys(readDeleted(meId)))
}

/** 刪除通知: hide it from 通知 (and its count) on this device. */
export function deleteNotification(meId: string, n: Pick<Notification, 'id' | 'at'>) {
  const now = Date.now()
  const kept = Object.fromEntries(Object.entries(readDeleted(meId)).filter(([id, at]) => id.startsWith('f:') || now - at < KEEP_MS))
  kept[n.id] = n.at
  localStorage.setItem(deletedKey(meId), JSON.stringify(kept))
  window.dispatchEvent(new Event(EVENT))
}

/** Re-render when notifications are seen or deleted (here or in another tab). */
export function useNotificationsChanged(meId: string): string {
  return useSyncExternalStore(subscribe, () => `${localStorage.getItem(keyFor(meId))}|${localStorage.getItem(deletedKey(meId))}`)
}

/** How many notifications came in since the user last opened 通知. */
export function useNotificationCount(db: DB, meId: string): number {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(keyFor(meId)))
  useNotificationsChanged(meId)
  // First time on this device: what is already there counts as seen, so the dot starts off.
  useEffect(() => {
    if (raw === null && meId) write(meId, Date.now())
  }, [raw, meId])
  if (raw === null || !meId) return 0
  const seen = Number(raw) || 0
  return notificationsOf(db, meId).filter((n) => n.at > seen).length
}
