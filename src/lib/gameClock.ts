import { useEffect } from 'react'

/* Shared by 計分版 and 賽事錄影. */

const pad = (n: number) => String(n).padStart(2, '0')
/** Under 10 s: tenths, "9.4" (rounded down, so it never shows 10.0); otherwise whole seconds, rounded up. */
export function tenths(ms: number): string | null {
  return ms < 10_000 ? (Math.floor(ms / 100) / 10).toFixed(1) : null
}
export function formatClock(ms: number): string {
  const t = tenths(ms)
  if (t) return t
  const s = Math.ceil(ms / 1000)
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`
}

/** Keeps the screen on while the clock runs, where the browser allows it. */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let cancelled = false
    const take = () =>
      navigator.wakeLock.request('screen').then((l) => {
        if (cancelled) void l.release()
        else lock = l
      }).catch(() => {})
    void take()
    const onVis = () => document.visibilityState === 'visible' && void take()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVis)
      void lock?.release()
    }
  }, [on])
}

/** Time's up: vibrate and a short double beep. */
export function buzz() {
  navigator.vibrate?.([300, 120, 300])
  try {
    const ctx = new AudioContext()
    for (const at of [0, 0.35]) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = 880
      g.gain.setValueAtTime(0.25, ctx.currentTime + at)
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.28)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + at)
      o.stop(ctx.currentTime + at + 0.3)
    }
    setTimeout(() => void ctx.close(), 1000)
  } catch {
    /* no audio: the vibration and the red 00:00 still show it */
  }
}
