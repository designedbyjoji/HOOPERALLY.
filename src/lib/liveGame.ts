import { useEffect, useRef, useState } from 'react'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { DB, Game } from '../types'
import { gamesOf, upcomingOf } from './selectors'
import { gameEnd, gameStart } from './utils'
import { useLivePrefs } from './livePrefs'

/**
 * 球局倒數 on the iPhone's Lock Screen and Dynamic Island (Live Activity) for the next game the player
 * is in: up from COUNTDOWN_MS before the start until the game ends, then with W / L buttons to report
 * the result until it is reported (or REPORT_MS has passed). The app can only start it while it is open,
 * so it appears the first time the app is opened in that window.
 * Native code: ios/App/App/LiveGame.swift, LiveGamePlugin.swift, ios/App/LiveScore/LiveGameWidget.swift.
 * Its push token goes to the server (saveLiveActivity), which updates it when the game changes
 * (api/_lib/liveActivity.ts).
 */

/** How long before the start the countdown appears. */
export const COUNTDOWN_MS = 3 * 60 * 60 * 1000
/** How long after the end it still asks for the result (a Live Activity lasts 8 hours at most anyway). */
export const REPORT_MS = 4 * 60 * 60 * 1000

/** The countdown's content: the Swift ContentState, the same as the server sends. */
interface CountdownState {
  title: string
  court: string
  /** epoch seconds */
  start: number
  end: number
  players: number
  capacity: number
  cancelled: boolean
}

interface LiveGame {
  show(o: { gameId: string; userId: string; state: CountdownState }): Promise<{ shown: boolean }>
  end(): Promise<void>
  addListener(event: 'token', cb: (e: { gameId: string; token: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'open', cb: (e: { hash: string }) => void): Promise<PluginListenerHandle>
}

const plugin = registerPlugin<LiveGame>('LiveGame')
const hasLiveGame = Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('LiveGame')

/**
 * The game to show now, if any: the player's soonest that starts within COUNTDOWN_MS or is being played;
 * else the one that ended last, within REPORT_MS, whose result they haven't reported.
 */
export function countdownGame(db: DB, userId: string, now = Date.now()): Game | undefined {
  const next = upcomingOf(db, userId).find((g) => gameStart(g).getTime() - now <= COUNTDOWN_MS && gameEnd(g).getTime() > now)
  if (next) return next
  return gamesOf(db, userId)
    .filter((g) => {
      const end = gameEnd(g).getTime()
      return end <= now && now - end < REPORT_MS && !db.results.some((r) => r.userId === userId && r.gameId === g.id)
    })
    .sort((a, b) => gameEnd(b).getTime() - gameEnd(a).getTime())[0]
}

function stateOf(db: DB, g: Game): CountdownState {
  return {
    title: g.title,
    court: db.courts.find((c) => c.id === g.courtId)?.name ?? '',
    start: gameStart(g).getTime() / 1000,
    end: gameEnd(g).getTime() / 1000,
    players: g.playerIds.length,
    capacity: g.capacity,
    cancelled: false,
  }
}

/**
 * Keep the countdown in step with the player's games (StoreProvider): start, update or take it down
 * on every refresh and once a minute, save its push token, and open the game when it is tapped.
 */
export function useLiveGame(db: DB, userId: string | null, ready: boolean, save: (gameId: string, token: string) => void) {
  const [tick, setTick] = useState(0)
  const saved = useRef(new Set<string>())
  const last = useRef<string | null>(null)
  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })

  useEffect(() => {
    if (!hasLiveGame) return
    const id = window.setInterval(() => document.visibilityState === 'visible' && setTick((t) => t + 1), 60_000)
    const onVis = () => document.visibilityState === 'visible' && setTick((t) => t + 1)
    document.addEventListener('visibilitychange', onVis)
    const handles = [
      plugin.addListener('token', ({ gameId, token }) => {
        if (saved.current.has(token)) return
        saved.current.add(token)
        saveRef.current(gameId, token)
      }),
      plugin.addListener('open', ({ hash }) => {
        location.hash = hash
      }),
    ]
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVis)
      handles.forEach((h) => void h.then((x) => x.remove()))
    }
  }, [])

  // 動態島 › 球局倒數 in 設定與動態 turned off: take it down and start none
  const { countdown: allowed } = useLivePrefs()

  useEffect(() => {
    // not before the first load: the countdown up from before would be taken down and started again
    if (!hasLiveGame || !ready) return
    const g = userId && allowed ? countdownGame(db, userId) : undefined
    if (!g) {
      // once on start-up too: a countdown left over from before can't be told apart until then
      if (last.current !== '') plugin.end().catch(() => {})
      last.current = ''
      return
    }
    const state = stateOf(db, g)
    // the phase too: at the start and the end it must be drawn again, though nothing in it changed
    const now = Date.now() / 1000
    const phase = now < state.start ? 'before' : now < state.end ? 'playing' : 'after'
    const key = JSON.stringify([g.id, userId, state, phase])
    if (key === last.current) return
    last.current = key
    plugin.show({ gameId: g.id, userId: userId!, state }).catch(() => {})
  }, [db, userId, ready, tick, allowed])
}
