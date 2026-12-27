import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

/**
 * 計分版 on the Lock Screen and in the Dynamic Island (iOS Live Activity).
 * Native code: ios/App/App/LiveScore.swift, LiveScorePlugin.swift and ios/App/LiveScore (the widget).
 * The page sends its state on every change; the activity's buttons (+1 AWAY, −1 復原, start/pause,
 * +1 HOME) change it while the app is away, and the page takes those changes back with `take`.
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

export function showLiveScore(state: LiveScoreState) {
  if (hasLiveScore) plugin.update({ state }).catch(() => {})
}

export function endLiveScore() {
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
