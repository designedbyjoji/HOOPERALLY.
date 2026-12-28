import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { liveOn, onLivePrefs } from './livePrefs'

/**
 * 計分版 on the Lock Screen and in the Dynamic Island (iOS Live Activity).
 * Native code: ios/App/App/LiveScore.swift, LiveScorePlugin.swift and ios/App/LiveScore (the widget).
 * The page sends its state on every change; the activity's buttons (+1 / -1 for each team,
 * start/pause) change it while the app is away, and the page takes those changes back with `take`.
 */

export interface LiveScoreState {
  away: number
  home: number
  total: number
  left: number
  endAt: number | null
  shotTotal: number
  shotAnchor: number
  shotOn: boolean
  /** which team scored each point still on the board, oldest first */
  log: ('away' | 'home')[]
}

/** What the activity's buttons can change. */
export type LiveScoreChanges = Pick<LiveScoreState, 'away' | 'home' | 'left' | 'endAt' | 'shotAnchor' | 'log'>

interface LiveScore {
  update(o: { state: LiveScoreState }): Promise<{ shown: boolean }>
  take(): Promise<Partial<LiveScoreChanges>>
  end(): Promise<void>
  addListener(event: 'change', cb: () => void): Promise<PluginListenerHandle>
}

const plugin = registerPlugin<LiveScore>('LiveScore')

export const hasLiveScore = Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('LiveScore')

/** The last state the page sent, to show again if 動態島 › 計分版 is turned back on while it is open. */
let lastState: LiveScoreState | null = null

/** Shown only while 動態島 › 計分版 in 設定與動態 is on. */
export function showLiveScore(state: LiveScoreState) {
  lastState = state
  if (hasLiveScore && liveOn('scoreboard')) plugin.update({ state }).catch(() => {})
}

if (hasLiveScore) {
  let was = liveOn('scoreboard')
  onLivePrefs(() => {
    const on = liveOn('scoreboard')
    if (on === was) return
    was = on
    if (!on) plugin.end().catch(() => {})
    else if (lastState) plugin.update({ state: lastState }).catch(() => {})
  })
}

export function endLiveScore() {
  lastState = null
  if (hasLiveScore) plugin.end().catch(() => {})
}

/** The buttons' changes since the page last looked, or null when there are none. */
export async function takeLiveScore(): Promise<LiveScoreChanges | null> {
  if (!hasLiveScore) return null
  const c = await plugin.take().catch(() => ({}) as Partial<LiveScoreChanges>)
  return c.away === undefined ? null : (c as LiveScoreChanges)
}

/** Called when the buttons changed something the page should take. */
export function onLiveScoreChange(cb: () => void): () => void {
  if (!hasLiveScore) return () => {}
  const h = plugin.addListener('change', cb)
  return () => void h.then((x) => x.remove())
}
