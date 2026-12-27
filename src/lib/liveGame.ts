import { useEffect, useRef, useState } from 'react'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { DB, Game } from '../types'
import { upcomingOf } from './selectors'
import { gameEnd, gameStart } from './utils'

/**
 * 球局倒數 on the iPhone's Lock Screen and Dynamic Island (Live Activity) for the next game the player
 * is in: up from COUNTDOWN_MS before the start until the game ends. The app can only start it while
 * it is open, so it appears the first time the app is opened in that window.
 * Native code: ios/App/App/LiveGame.swift, LiveGamePlugin.swift, ios/App/LiveScore/LiveGameWidget.swift.
 * Its push token goes to the server (saveLiveActivity), which updates it when the game changes
 * (api/_lib/liveActivity.ts).
 */

/** How long before the start the countdown appears. */
export const COUNTDOWN_MS = 3 * 60 * 60 * 1000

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
  show(o: { gameId: string; state: CountdownState }): Promise<{ shown: boolean }>
  end(): Promise<void>
  addListener(event: 'token', cb: (e: { gameId: string; token: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'open', cb: (e: { hash: string }) => void): Promise<PluginListenerHandle>
}

const plugin = registerPlugin<LiveGame>('LiveGame')
const hasLiveGame = Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('LiveGame')

/** The game to count down to now, if any: the player's soonest that starts within COUNTDOWN_MS or is being played. */
export function countdownGame(db: DB, userId: string, now = Date.now()): Game | undefined {
  return upcomingOf(db, userId).find((g) => gameStart(g).getTime() - now <= COUNTDOWN_MS && gameEnd(g).getTime() > now)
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

  useEffect(() => {
    // not before the first load: the countdown up from before would be taken down and started again
    if (!hasLiveGame || !ready) return
    const g = userId ? countdownGame(db, userId) : undefined
    if (!g) {
      // once on start-up too: a countdown left over from before can't be told apart until then
      if (last.current !== '') plugin.end().catch(() => {})
      last.current = ''
      return
    }
    const state = stateOf(db, g)
    const key = JSON.stringify([g.id, state])
    if (key === last.current) return
    last.current = key
    plugin.show({ gameId: g.id, state }).catch(() => {})
  }, [db, userId, ready, tick])
}
