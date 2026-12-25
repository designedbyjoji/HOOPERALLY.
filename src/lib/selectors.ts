import type { DB, Game, User } from '../types'
import { gameStart, isPast, threadKeyOf } from './utils'

export const courtOf = (db: DB, g: Game) => db.courts.find((c) => c.id === g.courtId)!
export const userOf = (db: DB, id: string) => db.users.find((u) => u.id === id)

export type FriendStatus = 'none' | 'outgoing' | 'incoming' | 'friends'

export function friendStatus(db: DB, meId: string, otherId: string): FriendStatus {
  const f = db.friendships.find((x) => x.key === threadKeyOf(meId, otherId))
  if (!f) return 'none'
  if (f.status === 'accepted') return 'friends'
  return f.from === meId ? 'outgoing' : 'incoming'
}

/** Whether a game belongs on 球局地圖 for meId: a 私人球局 only for its host's friends, its host and its players. */
export function onMapFor(db: DB, meId: string, g: Game): boolean {
  return !g.isPrivate || g.hostId === meId || g.playerIds.includes(meId) || friendStatus(db, meId, g.hostId) === 'friends'
}

export function friendsOf(db: DB, userId: string): User[] {
  return db.friendships
    .filter((f) => f.status === 'accepted' && (f.from === userId || f.to === userId))
    .map((f) => userOf(db, f.from === userId ? f.to : f.from))
    .filter((u): u is User => !!u)
}

export function incomingRequests(db: DB, userId: string): User[] {
  return db.friendships
    .filter((f) => f.status === 'pending' && f.to === userId)
    .map((f) => userOf(db, f.from))
    .filter((u): u is User => !!u)
}

export function gamesOf(db: DB, userId: string): Game[] {
  return db.games.filter((g) => g.playerIds.includes(userId))
}

/**
 * A profile's numbers, counted by the server (User.stats): db only has the signed-in player's own
 * friendships and results, not everyone's. Counted here only for a user without them.
 */
export function statsOf(db: DB, userId: string) {
  const stats = userOf(db, userId)?.stats
  if (stats) return stats
  const mine = db.results.filter((r) => r.userId === userId)
  return {
    friends: friendsOf(db, userId).length,
    games: gamesOf(db, userId).length,
    wins: mine.filter((r) => r.result === 'win').length,
    losses: mine.filter((r) => r.result === 'loss').length,
  }
}

export function upcomingOf(db: DB, userId: string): Game[] {
  return gamesOf(db, userId)
    .filter((g) => !isPast(g))
    .sort((a, b) => gameStart(a).getTime() - gameStart(b).getTime())
}

export function recruitingHostedBy(db: DB, userId: string): Game[] {
  return db.games
    .filter((g) => g.hostId === userId && !isPast(g) && g.playerIds.length < g.capacity)
    .sort((a, b) => gameStart(a).getTime() - gameStart(b).getTime())
}
