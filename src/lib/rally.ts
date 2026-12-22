import { useSyncExternalStore } from 'react'
import { lessMotion, RALLY_MS, wait } from '../components/Loader'
import type { RallyPhase } from '../components/Loader'

/**
 * The court animation (RallyOverlay) for moments that change pages underneath it, such as signing in:
 * the login page goes away while it plays, so it lives here and is drawn by <RallyHost> in App.tsx,
 * outside the routes.
 */
export type RallyState = { phase: RallyPhase; working: string; done: string; failed: string }

let state: RallyState | null = null
const subs = new Set<() => void>()
function set(next: RallyState | null) {
  state = next
  subs.forEach((f) => f())
}

export function useRally(): RallyState | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => state,
  )
}

/**
 * Plays the court while `task` runs, for at least RALLY_MS.min. `task` resolves to the words for
 * the end and, optionally, where to go (called as the ball lands, so the next page is drawn by the
 * time the red lifts), or to null when it failed. Resolves true once it has all played out.
 */
export async function playRally(
  words: { working: string; failed: string },
  task: () => Promise<{ done: string; go?: () => void } | null>,
): Promise<boolean> {
  const ms = (n: number) => (lessMotion() ? Math.min(n, 150) : n)
  const base = { ...words, done: '' }
  set({ ...base, phase: 'working' })
  const [result] = await Promise.all([task().catch(() => null), wait(ms(RALLY_MS.min))])
  if (!result) {
    set({ ...base, phase: 'failed' })
    await wait(ms(RALLY_MS.fail))
    set(null)
    return false
  }
  set({ ...base, done: result.done, phase: 'done' })
  result.go?.()
  await wait(ms(RALLY_MS.done))
  set({ ...base, done: result.done, phase: 'leaving' })
  await wait(ms(RALLY_MS.leave))
  set(null)
  return true
}
