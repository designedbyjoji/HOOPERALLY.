/**
 * 球局倒數 on the iPhone's Lock Screen and Dynamic Island (Live Activity, ios/App/App/LiveGame.swift).
 * The app starts it itself (src/lib/liveGame.ts) and saves its push token here (live_activities);
 * when the game changes (someone joins or leaves, the host edits or cancels it), every phone counting
 * down to it gets the new state. The content-state's keys are the Swift ContentState's.
 */
import { db } from './db.js'
import { sendLiveActivity } from './apns.js'
import { scheduleCallbacks } from './qstash.js'

export interface GameCountdown {
  title: string
  court: string
  /** epoch seconds */
  start: number
  end: number
  players: number
  capacity: number
  cancelled: boolean
}

/** A game's date and HH:mm in Taiwan time, as epoch seconds; an end at or before the start is the next day. */
export function gameTimes(date: string, startTime: string, endTime: string): { start: number; end: number } {
  const start = Date.parse(`${date}T${startTime}:00+08:00`) / 1000
  let end = Date.parse(`${date}T${endTime}:00+08:00`) / 1000
  if (endTime <= startTime) end += 86_400
  return { start, end }
}

/** The countdown's state for a game, or null when the game is gone. */
export async function countdownOf(gameId: string): Promise<GameCountdown | null> {
  const [g] = (await db()`
    select g.title, g.date, g.start_time, g.end_time, g.capacity, c.name as court,
           (select count(*)::int from game_players p where p.game_id = g.id) as players
    from games g join courts c on c.id = g.court_id
    where g.id = ${gameId}`) as { title: string; date: string; start_time: string; end_time: string; capacity: number; court: string; players: number }[]
  if (!g) return null
  return {
    title: g.title,
    court: g.court,
    ...gameTimes(g.date, g.start_time, g.end_time),
    players: g.players,
    capacity: g.capacity,
    cancelled: false,
  }
}

/**
 * The next moment the countdown's look changes, when the phone draws it again: an hour before the start
 * (the collapsed Dynamic Island goes from "1h" to a running countdown), the start, the end.
 * The same as LiveGameActivity.content in the app.
 */
export function staleAt(s: GameCountdown, now = Date.now() / 1000): number {
  return [s.start - 3600, s.start, s.end].find((t) => t > now) ?? s.end
}

/** The tokens of the countdowns for a game (optionally only one player's). */
export async function tokensOf(gameId: string, userId?: string): Promise<string[]> {
  const rows = (userId
    ? await db()`select token from live_activities where game_id = ${gameId} and user_id = ${userId}`
    : await db()`select token from live_activities where game_id = ${gameId}`) as { token: string }[]
  return rows.map((r) => r.token)
}

async function send(tokens: string[], aps: Record<string, unknown>) {
  if (!tokens.length) return
  const results = await sendLiveActivity(tokens, aps)
  const gone = [...results].filter(([, r]) => r === 'gone').map(([t]) => t)
  if (gone.length) await db()`delete from live_activities where token = any(${gone})`
  console.log('live activity', aps.event, `${tokens.length} tokens`, [...results.values()].join(','))
}

/** Show a game's new state on every phone counting down to it. Never throws. */
export async function updateCountdowns(gameId: string): Promise<void> {
  try {
    const state = await countdownOf(gameId)
    if (state) await send(await tokensOf(gameId), { event: 'update', 'content-state': state, 'stale-date': staleAt(state) })
  } catch (e) {
    console.error('updateCountdowns failed', e)
  }
}

/**
 * Take countdowns down: a player who left, or (with `cancelled`) everyone's when the host cancelled,
 * which stays up a little while saying so. Never throws.
 */
export async function endCountdowns(tokens: string[], state: GameCountdown | null, cancelled = false): Promise<void> {
  try {
    if (!state) return
    const now = Math.floor(Date.now() / 1000)
    await send(tokens, {
      event: 'end',
      'content-state': { ...state, cancelled },
      'dismissal-date': cancelled ? now + 30 * 60 : now,
    })
    if (tokens.length) await db()`delete from live_activities where token = any(${tokens})`
  } catch (e) {
    console.error('endCountdowns failed', e)
  }
}

/**
 * Have QStash call back (type liveTick) at each moment the countdown's look changes (staleAt's), so it is
 * pushed again then and the phone draws it again: on its own it may stay at 0:00 until the app is opened.
 * Asked again whenever a phone starts counting down or the game's times change. Never throws.
 */
export async function scheduleTicks(gameId: string): Promise<void> {
  try {
    const s = await countdownOf(gameId)
    if (s) await scheduleCallbacks(`live-${gameId}`, { type: 'liveTick', gameId }, [s.start - 3600, s.start, s.end])
  } catch (e) {
    console.error('scheduleTicks failed', e)
  }
}
