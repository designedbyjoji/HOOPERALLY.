import { useSyncExternalStore } from 'react'
import { Capacitor } from '@capacitor/core'

/**
 * 動態島 in 設定與動態: which Live Activities this iPhone shows, kept on the device.
 * Each kind has its own switch; the main switch is on while any of them is, and turning it back on
 * brings back the kinds that were on before it was turned off.
 */
export type LiveKind = 'countdown' | 'scoreboard'

export const LIVE_KINDS: { kind: LiveKind; label: string; hint: string }[] = [
  { kind: 'countdown', label: '球局倒數', hint: '球局開始前 3 小時起顯示倒數，結束後可直接回報戰績' },
  { kind: 'scoreboard', label: '計分版', hint: '使用計分版時顯示比分與計時，可直接加減分' },
]

type Prefs = Record<LiveKind, boolean> & { last?: LiveKind[] }

const KEY = 'live-activities'
const ALL_ON: Prefs = { countdown: true, scoreboard: true }

/** Only the iOS app has Live Activities. */
export const hasLiveActivities = Capacitor.getPlatform() === 'ios'

const listeners = new Set<() => void>()
let raw: string | null = localStorage.getItem(KEY)

function read(r: string | null): Prefs {
  try {
    return r ? { ...ALL_ON, ...(JSON.parse(r) as Partial<Prefs>) } : ALL_ON
  } catch {
    return ALL_ON
  }
}

export function livePrefs(): Prefs {
  return read(raw)
}

export function liveOn(kind: LiveKind): boolean {
  return livePrefs()[kind]
}

function write(p: Prefs) {
  raw = JSON.stringify(p)
  try {
    localStorage.setItem(KEY, raw)
  } catch {
    /* storage off: holds until the app closes */
  }
  listeners.forEach((l) => l())
}

export function setLiveKind(kind: LiveKind, on: boolean) {
  write({ ...livePrefs(), [kind]: on })
}

/** The main switch: off turns every kind off (remembering which were on), on brings them back. */
export function setLiveAll(on: boolean) {
  const p = livePrefs()
  if (!on) {
    const last = LIVE_KINDS.map((k) => k.kind).filter((k) => p[k])
    return write({ countdown: false, scoreboard: false, last })
  }
  const back = p.last?.length ? p.last : LIVE_KINDS.map((k) => k.kind)
  write({ countdown: back.includes('countdown'), scoreboard: back.includes('scoreboard') })
}

export function onLivePrefs(cb: () => void): () => void {
  listeners.add(cb)
  return () => void listeners.delete(cb)
}

export function useLivePrefs(): Prefs & { any: boolean } {
  const r = useSyncExternalStore(onLivePrefs, () => raw)
  const p = read(r)
  return { ...p, any: LIVE_KINDS.some((k) => p[k.kind]) }
}
