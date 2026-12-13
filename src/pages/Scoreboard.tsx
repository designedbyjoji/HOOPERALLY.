import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLightChrome, useUI } from '../components/ui'
import { IconBack } from '../components/Icons'

/**
 * 計分版 (SCOREBOARD): tap a team's half to add a point (hold to take one back).
 * The game clock in the middle runs on its own; tap the time to type a new one.
 * Scores and clock are kept in localStorage so a refresh or a locked phone loses nothing.
 */

type Team = 'away' | 'home'

interface Saved {
  away: number
  home: number
  /** clock length the user set, in seconds */
  total: number
  /** ms left while paused */
  left: number
  /** when running: the time (Date.now()) the clock hits zero */
  endAt: number | null
}

const KEY = 'hooperally.scoreboard'
const DEFAULT: Saved = { away: 0, home: 0, total: 15 * 60, left: 15 * 60 * 1000, endAt: null }
const HOLD_MS = 500
/** how long the 「−1 復原」 chip stays after a point is added */
const UNDO_MS = 4000

function load(): Saved {
  try {
    const s = { ...DEFAULT, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>) }
    // a clock that ran out while the page was closed
    if (s.endAt !== null && s.endAt <= Date.now()) return { ...s, left: 0, endAt: null }
    return s
  } catch {
    return DEFAULT
  }
}

const pad = (n: number) => String(n).padStart(2, '0')
function formatClock(ms: number): string {
  const s = Math.ceil(ms / 1000)
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`
}

/** "15" → 15:00, "1230" → 12:30, "12:30" → 12:30, "90" → 90:00. Null if it isn't a time. */
function parseClock(text: string): number | null {
  const t = text.trim()
  let m: number
  let s: number
  if (t.includes(':')) {
    const [a, b = ''] = t.split(':')
    if (!/^\d{0,2}$/.test(a) || !/^\d{0,2}$/.test(b)) return null
    m = Number(a || 0)
    s = Number(b || 0)
  } else {
    if (!/^\d{1,4}$/.test(t)) return null
    if (t.length <= 2) {
      m = Number(t)
      s = 0
    } else {
      m = Number(t.slice(0, -2))
      s = Number(t.slice(-2))
    }
  }
  if (s > 59) return null
  const total = m * 60 + s
  return total > 0 ? total : null
}

export function Scoreboard() {
  useLightChrome()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const [st, setSt] = useState<Saved>(load)
  const [now, setNow] = useState(() => Date.now())
  const [editing, setEditing] = useState(false)
  const [bump, setBump] = useState<Record<Team, number>>({ away: 0, home: 0 })
  // after a +1, that team shows a 「−1 復原」 chip for a few seconds
  const [undo, setUndo] = useState<Record<Team, boolean>>({ away: false, home: false })
  const undoTimers = useRef<Record<Team, number | undefined>>({ away: undefined, home: undefined })
  useEffect(() => () => Object.values(undoTimers.current).forEach((t) => clearTimeout(t)), [])
  const showUndo = (team: Team) => {
    clearTimeout(undoTimers.current[team])
    setUndo((u) => ({ ...u, [team]: true }))
    undoTimers.current[team] = window.setTimeout(() => setUndo((u) => ({ ...u, [team]: false })), UNDO_MS)
  }

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(st)), [st])

  const running = st.endAt !== null
  const left = running ? Math.max(0, st.endAt! - now) : st.left

  // tick while running; stop (and buzz) at zero
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      const t = Date.now()
      setNow(t)
      if (st.endAt! <= t) {
        setSt((s) => ({ ...s, left: 0, endAt: null }))
        buzz()
      }
    }, 200)
    return () => clearInterval(id)
  }, [running, st.endAt])

  useWakeLock(running)

  const score = (team: Team, d: 1 | -1) => {
    setSt((s) => ({ ...s, [team]: Math.max(0, s[team] + d) }))
    if (d === 1) {
      setBump((b) => ({ ...b, [team]: b[team] + 1 }))
      showUndo(team)
    }
    navigator.vibrate?.(d === 1 ? 15 : [30, 40, 30])
  }

  const toggleClock = () => {
    const t = Date.now()
    setNow(t)
    setSt((s) => {
      if (s.endAt !== null) return { ...s, left: Math.max(0, s.endAt - t), endAt: null }
      const from = s.left > 0 ? s.left : s.total * 1000
      return { ...s, left: from, endAt: t + from }
    })
  }

  const resetClock = () => setSt((s) => ({ ...s, left: s.total * 1000, endAt: null }))

  const startEdit = () => {
    if (running) toggleClock()
    setEditing(true)
  }
  const commitEdit = (text: string) => {
    setEditing(false)
    const total = parseClock(text)
    if (total === null) {
      if (text.trim()) toast('請輸入時間，例如 15 或 12:30')
      return
    }
    setSt((s) => ({ ...s, total, left: total * 1000, endAt: null }))
  }

  const resetScores = async () => {
    if (st.away === 0 && st.home === 0) return
    if (await confirm({ title: '比分歸零？', message: '兩隊分數都會回到 0，計時器不受影響。', confirmText: '歸零', danger: true })) {
      setSt((s) => ({ ...s, away: 0, home: 0 }))
    }
  }

  const paused = !running && left !== st.total * 1000

  return (
    <div className="sb-page">
      <header className="gmap-head light">
        <button className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">SCOREBOARD</span>
          <span className="gmap-sub">計分版</span>
        </h1>
        <button className="sb-reset-scores" onClick={resetScores} aria-label="比分歸零">歸零</button>
      </header>

      <div className="sb-court">
        <span className="sb-team away" aria-hidden>AWAY</span>
        <div className="sb-pill">
          <TeamHalf team="away" score={st.away} bump={bump.away} onScore={score} />
          <TeamHalf team="home" score={st.home} bump={bump.home} onScore={score} />
          {(['away', 'home'] as Team[]).map((t) =>
            undo[t] && st[t] > 0 ? (
              <button
                key={t}
                className={`sb-undo ${t}`}
                onClick={() => {
                  setSt((s) => ({ ...s, [t]: Math.max(0, s[t] - 1) }))
                  navigator.vibrate?.([30, 40, 30])
                  showUndo(t) // keep it up a moment longer in case of several extra taps
                }}
                aria-label={`${t === 'away' ? 'AWAY' : 'HOME'} 扣回 1 分`}
              >
                −1 復原
              </button>
            ) : null,
          )}

          <div className={'sb-clock' + (left === 0 ? ' done' : '')}>
            {editing ? (
              <ClockInput initial={formatClock(left)} onDone={commitEdit} />
            ) : (
              <button className="sb-time" onClick={startEdit} aria-label={`剩餘時間 ${formatClock(left)}，點一下輸入時間`}>
                {formatClock(left)}
              </button>
            )}
            <div className="sb-clock-btns">
              <button className="sb-play" onClick={toggleClock} aria-label={running ? '暫停' : '開始計時'}>
                {running ? <PauseIcon /> : <PlayIcon />}
              </button>
              {paused && (
                <button className="sb-restart" onClick={resetClock} aria-label="計時重設">
                  <RestartIcon />
                </button>
              )}
            </div>
          </div>
        </div>
        <span className="sb-team home" aria-hidden>HOME</span>
        {/* wide screens: the reset sits on the centre line under the pill (phones use the header) */}
        <button className="sb-reset-pill" onClick={resetScores}>比分歸零</button>
        <span className="sb-mark" aria-hidden>HOOPERALLY.</span>
      </div>
    </div>
  )
}

/** One half of the pill. Tap = +1; hold = −1 (for a mis-tap). */
function TeamHalf({ team, score, bump, onScore }: { team: Team; score: number; bump: number; onScore: (t: Team, d: 1 | -1) => void }) {
  const timer = useRef<number | undefined>(undefined)
  const held = useRef(false)
  const label = team === 'away' ? 'AWAY' : 'HOME'

  const down = () => {
    held.current = false
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      held.current = true
      onScore(team, -1)
    }, HOLD_MS)
  }
  const cancel = () => clearTimeout(timer.current)

  return (
    <button
      className={`sb-half ${team}`}
      onPointerDown={down}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        // a hold already took a point back; the click that follows it shouldn't add one
        if (held.current) held.current = false
        else onScore(team, 1)
      }}
      aria-label={`${label} ${score} 分，點一下加 1 分，長按減 1 分`}
    >
      <span key={bump} className={'sb-score' + (score >= 100 ? ' three' : '') + (bump ? ' bump' : '')}>{score}</span>
    </button>
  )
}

function ClockInput({ initial, onDone }: { initial: string; onDone: (v: string) => void }) {
  const [v, setV] = useState('')
  const done = useRef(false)
  const finish = (text: string) => {
    if (done.current) return
    done.current = true
    onDone(text)
  }
  return (
    <input
      className="sb-time sb-time-input"
      autoFocus
      inputMode="numeric"
      enterKeyHint="done"
      maxLength={5}
      placeholder={initial}
      value={v}
      onChange={(e) => setV(e.target.value.replace(/[^\d:]/g, ''))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(v)
        if (e.key === 'Escape') finish('')
      }}
      onBlur={() => finish(v)}
      aria-label="輸入時間（分鐘，或 分:秒）"
    />
  )
}

/** Keeps the screen on while the clock runs, where the browser allows it. */
function useWakeLock(on: boolean) {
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
function buzz() {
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

const PlayIcon = () => (
  <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden>
    <circle cx="28" cy="28" r="28" fill="currentColor" />
    <path d="M22 17.5v21l17-10.5z" fill="#fff" />
  </svg>
)
const PauseIcon = () => (
  <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden>
    <circle cx="28" cy="28" r="28" fill="currentColor" />
    <rect x="19.5" y="17.5" width="6" height="21" rx="1.5" fill="#fff" />
    <rect x="30.5" y="17.5" width="6" height="21" rx="1.5" fill="#fff" />
  </svg>
)
const RestartIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 12a8 8 0 1 0 2.6-5.9" />
    <path d="M4 4v5h5" />
  </svg>
)
