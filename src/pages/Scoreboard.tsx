import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLightChrome, useUI } from '../components/ui'
import { IconBack } from '../components/Icons'
import { buzz, formatClock, parseClock, tenths, useWakeLock } from '../lib/gameClock'
import { endLiveScore, onLiveScoreChange, showLiveScore, takeLiveScore } from '../lib/liveScore'

/**
 * 計分版 (SCOREBOARD): tap a team's half to add a point (hold to take one back).
 * The game clock in the middle runs on its own; tap the time to type a new one.
 * Under it, the shot clock (進攻計時, 24 s by default) runs with the game clock:
 * tap it to reset to full, hold it to set the seconds. The SHOT CLOCK panel bottom-left
 * switches the shot clock and the second (14 s) reset button on and off.
 * Under 10 seconds both clocks show tenths, like a real scoreboard.
 * Scores and clocks are kept in localStorage so a refresh or a locked phone loses nothing.
 * In the iOS app the board also shows on the Lock Screen and in the Dynamic Island (lib/liveScore.ts),
 * with +1 for each team, 「−1 復原」 and start/pause; what those buttons change comes back here.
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
  /** shot clock length, in seconds */
  shotTotal: number
  /** the game clock's ms-left at the moment the shot clock was last reset to full */
  shotAnchor: number
  /** the second reset (offensive rebound etc.), in seconds, and whether its button shows */
  shotShort: number
  shotShortOn: boolean
  /** whether the shot clock is used at all */
  shotOn: boolean
  /** which team scored each point still on the board, oldest first: the Live Activity's 「−1 復原」 takes the last */
  log: Team[]
}

const KEY = 'hooperally.scoreboard'
const DEFAULT: Saved = { away: 0, home: 0, total: 15 * 60, left: 15 * 60 * 1000, endAt: null, shotTotal: 24, shotAnchor: 15 * 60 * 1000, shotShort: 14, shotShortOn: false, shotOn: true, log: [] }
const HOLD_MS = 500
/** how long the 「−1 復原」 chip stays after a point is added */
const UNDO_MS = 4000

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>
    const s = { ...DEFAULT, ...raw }
    if (!Array.isArray(s.log)) s.log = []
    // saved before the shot clock existed: start it full from where the game clock is
    if (raw.shotAnchor === undefined) s.shotAnchor = s.endAt !== null ? Math.max(0, s.endAt - Date.now()) : s.left
    // a clock that ran out while the page was closed
    if (s.endAt !== null && s.endAt <= Date.now()) return { ...s, left: 0, endAt: null }
    return s
  } catch {
    return DEFAULT
  }
}

/** One point off `team`, and off the end of the log. */
function takeBack(s: Saved, team: Team): Saved {
  if (s[team] === 0) return s
  const i = s.log.lastIndexOf(team)
  return { ...s, [team]: s[team] - 1, log: i < 0 ? s.log : [...s.log.slice(0, i), ...s.log.slice(i + 1)] }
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

  // Live Activity: first take what its buttons changed while the page was closed, then show every change.
  const [liveReady, setLiveReady] = useState(false)
  useEffect(() => {
    const take = () =>
      takeLiveScore().then((c) => {
        if (c) {
          setNow(Date.now())
          setSt((s) => ({ ...s, ...c }))
        }
      })
    void take().finally(() => setLiveReady(true))
    const off = onLiveScoreChange(() => void take())
    const onVis = () => document.visibilityState === 'visible' && void take()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      off()
      document.removeEventListener('visibilitychange', onVis)
      endLiveScore()
    }
  }, [])
  useEffect(() => {
    if (!liveReady) return
    const { away, home, total, left, endAt, shotTotal, shotAnchor, shotOn, log } = st
    showLiveScore({ away, home, total, left, endAt, shotTotal, shotAnchor, shotOn, log })
  }, [st, liveReady])

  const running = st.endAt !== null
  const left = running ? Math.max(0, st.endAt! - now) : st.left
  // the shot clock counts down with the game clock, from the moment it was last reset
  const shotLeft = Math.max(0, st.shotTotal * 1000 - (st.shotAnchor - left))

  // tick while running; stop (and buzz) when the game clock or the shot clock hits zero
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      const t = Date.now()
      setNow(t)
      const shotEnd = st.shotAnchor - st.shotTotal * 1000 // game-clock ms-left at which the shot clock runs out
      if (st.endAt! <= t) {
        setSt((s) => ({ ...s, left: 0, endAt: null }))
        buzz()
      } else if (st.shotOn && shotEnd > 0 && st.endAt! - t <= shotEnd) {
        setSt((s) => ({ ...s, left: shotEnd, endAt: null }))
        buzz()
      }
    }, 50)
    return () => clearInterval(id)
  }, [running, st.endAt, st.shotAnchor, st.shotTotal, st.shotOn])

  useWakeLock(running)

  const score = (team: Team, d: 1 | -1) => {
    setSt((s) => (d === 1 ? { ...s, [team]: s[team] + 1, log: [...s.log, team].slice(-50) } : takeBack(s, team)))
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
      // a fresh period, or a shot clock that ran out: start the shot clock full
      const shotOut = s.shotTotal * 1000 - (s.shotAnchor - s.left) <= 0
      return { ...s, left: from, endAt: t + from, shotAnchor: s.left > 0 && !shotOut ? s.shotAnchor : from }
    })
  }

  const resetClock = () => setSt((s) => ({ ...s, left: s.total * 1000, endAt: null, shotAnchor: s.total * 1000 }))

  /** shot clock to `sec` seconds (full by default), running or not */
  const resetShot = (sec?: number) => {
    const t = Date.now()
    setNow(t)
    setSt((s) => {
      const cur = s.endAt !== null ? Math.max(0, s.endAt - t) : s.left
      return { ...s, shotAnchor: cur + (s.shotTotal - (sec ?? s.shotTotal)) * 1000 }
    })
    navigator.vibrate?.(15)
  }
  const [shotSettings, setShotSettings] = useState(false)
  const openShotSettings = () => {
    if (running) toggleClock()
    setShotSettings(true)
  }
  const saveShotSettings = (v: { total: number; short: number }) => {
    setShotSettings(false)
    // a new length starts the shot clock full; otherwise leave it where it is
    setSt((s) => ({ ...s, shotTotal: v.total, shotShort: v.short, shotAnchor: v.total !== s.shotTotal ? s.left : s.shotAnchor }))
  }
  /** the panel's switches; turning the shot clock on starts it full */
  const toggleShot = () => {
    const t = Date.now()
    setNow(t)
    setSt((s) => ({ ...s, shotOn: !s.shotOn, shotAnchor: s.endAt !== null ? Math.max(0, s.endAt - t) : s.left }))
  }
  const toggleShort = () => setSt((s) => ({ ...s, shotShortOn: !s.shotShortOn }))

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
    setSt((s) => ({ ...s, total, left: total * 1000, endAt: null, shotAnchor: total * 1000 }))
  }

  const resetScores = async () => {
    if (st.away === 0 && st.home === 0) return
    if (await confirm({ title: '比分歸零？', message: '兩隊分數都會回到 0，計時器不受影響。', confirmText: '歸零', danger: true })) {
      setSt((s) => ({ ...s, away: 0, home: 0, log: [] }))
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
                  setSt((s) => takeBack(s, t))
                  navigator.vibrate?.([30, 40, 30])
                  showUndo(t) // keep it up a moment longer in case of several extra taps
                }}
                aria-label={`${t === 'away' ? 'AWAY' : 'HOME'} 扣回 1 分`}
              >
                −1 復原
              </button>
            ) : null,
          )}

          <div className="sb-center">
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
          {st.shotOn && <ShotClock
            ms={shotLeft}
            total={st.shotTotal}
            short={st.shotShortOn ? st.shotShort : null}
            onReset={resetShot}
            onSettings={openShotSettings}
          />}
          </div>
        </div>
        <span className="sb-team home" aria-hidden>HOME</span>
        {/* wide screens: the reset sits on the centre line under the pill (phones use the header) */}
        <button className="sb-reset-pill" onClick={resetScores}>比分歸零</button>
        <ShotPanel
          shotOn={st.shotOn}
          shortOn={st.shotShortOn}
          short={st.shotShort}
          onToggleShot={toggleShot}
          onToggleShort={toggleShort}
        />
        <span className="sb-mark" aria-hidden>HOOPERALLY.</span>
      </div>
      {shotSettings && (
        <ShotSettings
          total={st.shotTotal}
          short={st.shotShort}
          shortOn={st.shotShortOn}
          onCancel={() => setShotSettings(false)}
          onSave={saveShotSettings}
        />
      )}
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

/**
 * The red 進攻計時 bar under the clock. Tap = back to full; hold = settings.
 * With the short reset on, a dark 14 button sits beside it.
 */
function ShotClock({ ms, total, short, onReset, onSettings }: {
  ms: number
  total: number
  short: number | null
  onReset: (sec?: number) => void
  onSettings: () => void
}) {
  const timer = useRef<number | undefined>(undefined)
  const held = useRef(false)
  const cancel = () => clearTimeout(timer.current)
  useEffect(() => cancel, [])
  const text = tenths(ms) ?? String(Math.ceil(ms / 1000))

  return (
    <div className="sb-shot-row">
      <button
        className={'sb-shot' + (ms === 0 ? ' done' : ms <= 5000 ? ' low' : '')}
        onPointerDown={() => {
          held.current = false
          cancel()
          timer.current = window.setTimeout(() => {
            held.current = true
            navigator.vibrate?.(30)
            onSettings()
          }, HOLD_MS)
        }}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (held.current) held.current = false
          else onReset()
        }}
        aria-label={`小錶 ${text} 秒，點一下重跑 ${total} 秒，長按調整秒數`}
      >
        {text}
      </button>
      {short !== null && (
        <button className="sb-shot-short" onClick={() => onReset(short)} aria-label={`二次進攻，小錶重設為 ${short} 秒`}>
          {short}
        </button>
      )}
    </div>
  )
}

/** Bottom-left SHOT CLOCK panel: the two switches and how to use the shot clock. Folds down to a chip. */
function ShotPanel({ shotOn, shortOn, short, onToggleShot, onToggleShort }: {
  shotOn: boolean
  shortOn: boolean
  short: number
  onToggleShot: () => void
  onToggleShort: () => void
}) {
  // open on big screens; folded on phones, where it would sit over the pill
  const [open, setOpen] = useState(
    () => window.matchMedia('(min-width: 1024px)').matches && !document.documentElement.classList.contains('sideways'),
  )
  return (
    <section className={'sb-panel' + (open ? ' open' : '')} aria-label="進攻計時設定">
      <button className="sb-panel-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M15 5l-7 7 7 7" />
        </svg>
        <span>SHOT CLOCK</span>
      </button>
      {/* always rendered, so folding can animate; inert while folded so its switches can't be tabbed to */}
      <div className="sb-panel-fold" inert={!open}>
        <div>
        <div className="sb-panel-body">
          <div className="sb-panel-row">
            <span>小錶</span>
            <button role="switch" aria-checked={shotOn} aria-label="小錶" className={'toggle' + (shotOn ? ' on' : '')} onClick={onToggleShot}>
              <i />
            </button>
          </div>
          <div className={'sb-panel-row' + (shotOn ? '' : ' off')}>
            <span>二次進攻錶</span>
            <button
              role="switch"
              aria-checked={shortOn}
              aria-label={`二次進攻錶（${short} 秒）`}
              className={'toggle' + (shortOn ? ' on' : '')}
              onClick={onToggleShort}
              disabled={!shotOn}
            >
              <i />
            </button>
          </div>
          <p className="sb-panel-help">
            點擊小錶：重跑秒數
            <br />
            長按小錶：調整秒數
          </p>
        </div>
        </div>
      </div>
    </section>
  )
}

/** Hold the shot clock: its seconds, and the second reset's when that is on. */
function ShotSettings({ total, short, shortOn, onCancel, onSave }: {
  total: number
  short: number
  shortOn: boolean
  onCancel: () => void
  onSave: (v: { total: number; short: number }) => void
}) {
  const { toast } = useUI()
  const [t, setT] = useState(String(total))
  const [sh, setSh] = useState(String(short))
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const save = () => {
    const nt = Number(t)
    const ns = Number(sh)
    if (!/^\d{1,2}$/.test(t) || nt < 1) return toast('小錶秒數請輸入 1–99，例如 24')
    if (shortOn && (!/^\d{1,2}$/.test(sh) || ns < 1 || ns >= nt)) return toast(`二次進攻秒數請輸入 1–${nt - 1}，例如 14`)
    onSave({ total: nt, short: shortOn ? ns : short })
  }
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 2)

  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <form
        className="dialog sb-shot-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sb-shot-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <h2 id="sb-shot-title">調整秒數</h2>
        <label className="sb-shot-field">
          <span>小錶</span>
          <input inputMode="numeric" enterKeyHint="done" value={t} onChange={(e) => setT(digits(e.target.value))} aria-label="小錶秒數" />
        </label>
        {shortOn && (
          <label className="sb-shot-field">
            <span>二次進攻錶</span>
            <input inputMode="numeric" enterKeyHint="done" value={sh} onChange={(e) => setSh(digits(e.target.value))} aria-label="二次進攻秒數" />
          </label>
        )}
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>取消</button>
          <button type="submit" className="btn btn-primary">完成</button>
        </div>
      </form>
    </div>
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
