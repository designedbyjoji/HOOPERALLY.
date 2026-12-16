import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../components/ui'
import { IconBack } from '../components/Icons'
import { inAppBrowser } from '../lib/auth'
import { canRecord, pickVideoType } from '../lib/tacticVideo'
import { buzz, useWakeLock } from '../lib/gameClock'
import { addChunk, beginClip, clearClip, readClip } from '../lib/clipStore'
import {
  FRAME, bugBox, bugHits, clockLeft, drawFrame, hasSavedBug, loadBug, nextPeriod, pause,
  TEAM_MAX, fontsChanged, periodName, resetShot, saveBug, shotEnd, toPeriod, toggleClock,
} from '../lib/scorebug'
import type { Brand, Bug, Periods, Side } from '../lib/scorebug'
import wordmarkSvg from '../assets/HOOPERALLY..svg'
import dbjSvg from '../assets/DBJ.svg'

/**
 * 賽事錄影: the phone's back camera, held sideways, with a SCOREBUG at the bottom that is scored live
 * while recording. Phones can't record their own screen from a web page, so every frame is drawn onto
 * a canvas — camera, brand mark, scorebug — and that canvas is both what is shown and what is recorded.
 * The scorebug's parts are tapped through clear buttons laid over the canvas:
 *   score: tap +1, hold −1 · clock: tap start/pause, hold back to the period's full time ·
 *   period: tap next period · shot clock: tap back to full · timeout bars: tap call one, hold give it back ·
 *   game name: the SCOREBUG settings.
 */

const HOLD_MS = 500
const BITRATE = 6_000_000

const mmss = (s: number) => {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

export function GameCam() {
  useDarkChrome()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const [b, setB] = useState<Bug>(loadBug)
  const bugRef = useRef(b)
  useLayoutEffect(() => {
    bugRef.current = b
  })
  useEffect(() => saveBug(b), [b])
  const [settings, setSettings] = useState(() => !hasSavedBug())
  const bugBtn = useRef<HTMLButtonElement>(null)
  const closeSettings = useCallback(() => setSettings(false), [])
  const portrait = useMedia('(orientation: portrait)')
  useWakeLock(true)

  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const cam = useCamera(videoRef)
  const rec = useRecorder(canvasRef)

  // draw every frame; the scorebug reads the latest state straight from the ref
  useEffect(() => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    c.width = FRAME.w
    c.height = FRAME.h
    const brand: Brand = { wordmark: new Image(), credit: new Image() }
    brand.wordmark.src = wordmarkSvg
    brand.credit.src = dbjSvg
    void document.fonts?.load('20px "Dela Gothic One"')
    let raf = 0
    const frame = () => {
      drawFrame(ctx, videoRef.current, cam.digital.current, brand, bugRef.current, Date.now())
      raf = requestAnimationFrame(frame)
    }
    frame()
    return () => cancelAnimationFrame(raf)
  }, [cam.digital])

  // a canvas doesn't make the browser fetch font files: ask for the ones holding the names' characters
  const names = b.game + b.away + b.home
  useEffect(() => {
    document.fonts
      ?.load('20px "Dela Gothic One"', names.toUpperCase() || 'A')
      .then(fontsChanged, () => {})
  }, [names])

  // the clocks stop (and buzz) when the period or the shot clock runs out
  const running = b.endAt !== null
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      const cur = bugRef.current
      if (cur.endAt === null) return
      const left = cur.endAt - Date.now()
      const se = cur.shot ? shotEnd(cur) : 0
      if (left > 0 && !(se > 0 && left <= se)) return
      const stopped = { ...cur, left: left <= 0 ? 0 : se, endAt: null }
      bugRef.current = stopped
      setB((s) => (s.endAt === null ? s : { ...s, left: stopped.left, endAt: null }))
      buzz()
    }, 50)
    return () => clearInterval(id)
  }, [running])

  const name = (side: Side) => b[side].trim() || (side === 'away' ? 'AWAY' : 'HOME')
  const score = (side: Side, d: 1 | -1) => {
    setB((s) => ({ ...s, score: { ...s.score, [side]: Math.max(0, s.score[side] + d) } }))
    navigator.vibrate?.(d === 1 ? 15 : [30, 40, 30])
  }
  const tapClock = () => {
    if (b.endAt === null && b.left <= 0) return toast('這一節結束了，點節次換下一節')
    setB((s) => toggleClock(s, Date.now()))
    navigator.vibrate?.(15)
  }
  const tapPeriod = () => {
    if (running) return toast('先暫停計時，再換下一節')
    setB(nextPeriod)
  }
  const timeout = (side: Side, d: 1 | -1) => {
    const used = b.used[side] + d
    if (used > b.timeouts) return toast(b.timeouts ? `${name(side)} 的暫停已經用完` : '沒有設定暫停次數')
    if (used < 0) return
    setB((s) => ({ ...pause(s, Date.now()), used: { ...s.used, [side]: used } }))
    navigator.vibrate?.(d === 1 ? 15 : [30, 40, 30])
    toast(d === 1 ? `${name(side)} 暫停，剩 ${b.timeouts - used} 次` : `${name(side)} 退回一次暫停`)
  }
  const resetGame = async () => {
    if (await confirm({ title: '重設比賽？', message: '比分、節次、時間與暫停次數都會重來，隊名和賽制會保留。', confirmText: '重設', danger: true })) {
      setB((s) => toPeriod({ ...s, score: { away: 0, home: 0 }, used: { away: 0, home: 0 } }, 0))
    }
  }

  const back = async () => {
    if (rec.phase === 'recording') {
      if (await confirm({ title: '結束錄影？', message: '錄影會停止，接著可以儲存影片。', confirmText: '結束錄影' })) rec.stop()
      return
    }
    if (history.length > 1) nav(-1)
    else nav('/')
  }

  const startRec = () => {
    if (cam.status !== 'on') return toast('相機還沒開啟')
    if (portrait) return toast('請把手機橫放再錄影')
    rec.start()
  }

  const box = bugBox()
  const hits = bugHits(b.shot > 0)
  const pct = (r: { left: number; top: number; width: number; height: number }): CSSProperties => ({
    left: `${r.left * 100}%`, top: `${r.top * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%`,
  })
  const live = rec.phase === 'recording'

  return (
    <div className="gc-page">
      <div className="gc-stage">
        <canvas ref={canvasRef} className="gc-canvas" aria-label="相機畫面與計分條" role="img" />
        <div
          className="gc-hits"
          style={{ left: `${(box.x / FRAME.w) * 100}%`, top: `${(box.y / FRAME.h) * 100}%`, width: `${(box.w / FRAME.w) * 100}%`, height: `${(box.h / FRAME.h) * 100}%` }}
        >
          <Hit style={pct(hits.away)} label={`${name('away')} ${b.score.away} 分，點一下加 1 分，長按減 1 分`} onTap={() => score('away', 1)} onHold={() => score('away', -1)} />
          <Hit style={pct(hits.home)} label={`${name('home')} ${b.score.home} 分，點一下加 1 分，長按減 1 分`} onTap={() => score('home', 1)} onHold={() => score('home', -1)} />
          <Hit style={pct(hits.clock)} label={running ? '暫停計時，長按重設本節時間' : '開始計時，長按重設本節時間'} onTap={tapClock} onHold={() => setB((s) => toPeriod(s, s.period))} />
          <Hit style={pct(hits.period)} label={`第 ${periodName(b.period, b.periods)} 節，點一下換下一節`} onTap={tapPeriod} />
          {hits.shot && <Hit style={pct(hits.shot)} label="進攻時間重跑" onTap={() => { setB((s) => resetShot(s, Date.now())); navigator.vibrate?.(15) }} />}
          <Hit style={pct(hits.awayTO)} label={`${name('away')} 叫暫停，長按退回`} onTap={() => timeout('away', 1)} onHold={() => timeout('away', -1)} />
          <Hit style={pct(hits.homeTO)} label={`${name('home')} 叫暫停，長按退回`} onTap={() => timeout('home', 1)} onHold={() => timeout('home', -1)} />
          <Hit style={pct(hits.game)} label="SCOREBUG 設定" onTap={() => setSettings(true)} />
        </div>
      </div>
      {/* the camera's own picture: in the page (some browsers send no frames otherwise) but unseen */}
      <video ref={videoRef} className="gc-src" playsInline muted autoPlay aria-hidden />

      <button className="gc-back" onClick={() => void back()} aria-label="返回">
        <IconBack width={26} height={26} />
      </button>

      {cam.status === 'error' && (
        <div className="gc-msg" role="alert">
          <p>{cam.message}</p>
          <button className="btn btn-primary" onClick={cam.retry}>再試一次</button>
        </div>
      )}
      {cam.status === 'on' && portrait && !live && (
        <div className="gc-msg gc-rotate" role="status">
          <RotateIcon />
          <p>請把手機橫放，錄出橫向的比賽影片</p>
        </div>
      )}

      {live && (
        <div className="gc-rec-time" role="status" aria-live="off">
          <i aria-hidden /> {mmss(rec.seconds)}
        </div>
      )}

      <button ref={bugBtn} className="gc-bug-btn" onClick={() => setSettings(true)}>
        <IconBack width={20} height={20} />
        <span>SCOREBUG</span>
      </button>

      <div className="gc-shutter" hidden={portrait && !live}>
        {cam.status === 'on' && cam.zooms.length > 1 && (
          <div className="gc-zoom" role="radiogroup" aria-label="鏡頭倍率">
            {[...cam.zooms].reverse().map((z) => (
              <button
                key={z}
                role="radio"
                aria-checked={cam.zoom === z}
                className={cam.zoom === z ? 'on' : ''}
                onClick={() => void cam.setZoom(z, live)}
                aria-label={`${z} 倍`}
              >
                {zoomText(z, cam.zoom === z)}
              </button>
            ))}
          </div>
        )}
        <button
          className={'gc-rec' + (live ? ' live' : '')}
          onClick={live ? rec.stop : startRec}
          disabled={rec.phase === 'arming' || rec.phase === 'saving'}
          aria-label={live ? `停止錄影（${mmss(rec.seconds)}）` : '開始錄影'}
        >
          <span className="gc-rec-dot" aria-hidden />
        </button>
      </div>

      {rec.phase === 'saving' && (
        <div className="gc-msg" role="status">
          <p>影片處理中…</p>
        </div>
      )}

      <BugSettings open={settings} b={b} setB={setB} origin={bugBtn} onClose={closeSettings} onReset={() => void resetGame()} />

      {rec.phase === 'review' && rec.clip && <Review rec={rec} />}
    </div>
  )
}

const zoomText = (z: number, on: boolean) => {
  const n = z === 0.5 ? '.5' : String(z)
  return on ? `${n}x` : n
}

/* ---------- the scorebug's tap targets ---------- */

function Hit({ style, label, onTap, onHold }: { style: CSSProperties; label: string; onTap: () => void; onHold?: () => void }) {
  const timer = useRef<number | undefined>(undefined)
  const held = useRef(false)
  const hold = useRef(onHold)
  useLayoutEffect(() => {
    hold.current = onHold
  })
  const cancel = () => clearTimeout(timer.current)
  useEffect(() => cancel, [])
  return (
    <button
      className="gc-hit"
      style={style}
      aria-label={label}
      onPointerDown={() => {
        held.current = false
        cancel()
        if (!hold.current) return
        timer.current = window.setTimeout(() => {
          held.current = true
          hold.current?.()
        }, HOLD_MS)
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        // a hold already did its thing; the click that follows it shouldn't too
        if (held.current) held.current = false
        else onTap()
      }}
    />
  )
}

/* ---------- SCOREBUG settings ---------- */

const FORMATS: { n: Periods; label: string }[] = [
  { n: 1, label: '一節制' },
  { n: 2, label: '兩節制' },
  { n: 4, label: '四節制' },
]

const MORPH = { duration: 380, easing: 'cubic-bezier(.22, .8, .24, 1)' }

/**
 * The SCOREBUG card grows out of the bottom-left SCOREBUG button and folds back into it, like the
 * 計分版's SHOT CLOCK panel: the dark box moves and stretches from the button's place and size to the
 * card's (radius kept round while it stretches), and the contents fade in once it is nearly open.
 */
function BugSettings({ open, b, setB, origin, onClose, onReset }: {
  open: boolean
  b: Bug
  setB: (f: (b: Bug) => Bug) => void
  /** the button the card opens from (hidden while the card is out) */
  origin: RefObject<HTMLElement | null>
  onClose: () => void
  onReset: () => void
}) {
  const { toast } = useUI()
  const card = useRef<HTMLElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const dim = useRef<HTMLDivElement>(null)

  /**
   * Plays the open ('in') or close ('out') morph; resolves when it ends (null: no animation).
   * Like the 計分版 SHOT CLOCK panel, the contents never stretch: the card's box grows out of the
   * button (a clip that starts at the button's size, round corners and all) while the card slides from
   * the button's place to the middle. Only transform, clip-path and opacity move, so it stays smooth.
   */
  const morph = useCallback((dir: 'in' | 'out'): Promise<unknown> | null => {
    const el = card.current
    const btn = origin.current
    const from = btn?.getBoundingClientRect()
    if (!el || !btn || !from?.width || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null
    const to = el.getBoundingClientRect()
    const r = parseFloat(getComputedStyle(btn).borderRadius) || 12
    const R = parseFloat(getComputedStyle(el).borderRadius) || 0
    const small = {
      transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)`,
      clipPath: `inset(0px ${Math.max(0, to.width - from.width)}px ${Math.max(0, to.height - from.height)}px 0px round ${r}px)`,
    }
    const big = { transform: 'translate(0px, 0px)', clipPath: `inset(0px 0px 0px 0px round ${R}px)` }
    const opts = { ...MORPH, fill: dir === 'out' ? ('forwards' as const) : ('none' as const) }
    const box = el.animate(dir === 'in' ? [small, big] : [big, small], opts)
    // the contents fade in once the box has mostly opened, and out before it folds (as on 計分版)
    const fade = dir === 'in'
      ? [{ opacity: 0 }, { opacity: 0, offset: 0.25 }, { opacity: 1, offset: 0.85 }, { opacity: 1 }]
      : [{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }]
    for (const c of el.children) (c as HTMLElement).animate(fade, opts)
    // only the dimming fades; the card itself stays solid, as on 計分版
    dim.current?.animate(dir === 'in' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], opts)
    return box.finished
  }, [origin])

  // The card is always in the page, laid out and ready (like the 計分版 panel), so opening it is only
  // the animation: no building it first. Folded, it is invisible and inert.
  const first = useRef(true)
  useLayoutEffect(() => {
    const wrap = backdrop.current
    const btn = origin.current
    if (!wrap) return
    const initial = first.current
    first.current = false
    wrap.getAnimations({ subtree: true }).forEach((a) => a.cancel())
    if (open) {
      wrap.style.opacity = ''
      wrap.inert = false
      if (btn) btn.style.visibility = 'hidden'
      void morph('in')
      return
    }
    wrap.inert = true
    const hide = () => {
      // see-through rather than hidden: it stays painted, so the next opening starts at once
      wrap.style.opacity = '0'
      if (btn) btn.style.visibility = ''
    }
    const done = initial ? null : morph('out')
    if (done) done.then(hide, () => {})
    else hide()
  }, [open, morph, origin])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const text = (k: 'game' | 'away' | 'home') => ({
    value: b[k],
    onChange: (e: { target: { value: string } }) => {
      const v = e.target.value
      setB((s) => ({ ...s, [k]: v }))
    },
  })
  // team names: at most TEAM_MAX characters. Not maxLength: that would cut a 注音 / 拼音 word while
  // it is still being typed, so the limit is applied once the word is chosen.
  const composing = useRef(false)
  const team = (k: 'away' | 'home') => ({
    value: b[k],
    onCompositionStart: () => {
      composing.current = true
    },
    onCompositionEnd: (e: { currentTarget: HTMLInputElement }) => {
      composing.current = false
      const v = e.currentTarget.value
      setB((s) => ({ ...s, [k]: clip(v) }))
    },
    onChange: (e: { target: { value: string } }) => {
      const v = e.target.value
      setB((s) => ({ ...s, [k]: composing.current ? v : clip(v) }))
    },
  })
  const clip = (v: string) => {
    const chars = [...v]
    if (chars.length <= TEAM_MAX) return v
    toast(`隊名最多 ${TEAM_MAX} 個字`)
    return chars.slice(0, TEAM_MAX).join('')
  }
  const setTimeouts = (n: number) =>
    setB((s) => ({ ...s, timeouts: n, used: { away: Math.min(s.used.away, n), home: Math.min(s.used.home, n) } }))
  const setFormat = (n: Periods) =>
    setB((s) => {
      const period = s.period >= s.periods ? n : Math.min(s.period, n - 1)
      const next = { ...s, periods: n }
      return period === s.period && s.period < s.periods ? next : toPeriod(next, period)
    })
  const chips = Array.from({ length: b.periods }, (_, i) => i)
  if (b.period >= b.periods) chips.push(b.periods)

  return (
    <div className="gc-set-backdrop" ref={backdrop} onClick={onClose}>
      <div className="gc-set-dim" ref={dim} aria-hidden />
      <section className="gc-set" ref={card} role="dialog" aria-modal="true" aria-label="SCOREBUG 設定" onClick={(e) => e.stopPropagation()}>
        <header className="gc-set-head">
          <button className="gc-set-back" onClick={onClose} aria-label="收起 SCOREBUG 設定">
            <IconBack />
            <span>SCOREBUG</span>
          </button>
          <button className="gc-set-reset" onClick={onReset}>重設比賽</button>
        </header>

        <input className="gc-set-game" placeholder="GAME NAME" maxLength={24} enterKeyHint="done" aria-label="比賽名稱" {...text('game')} />

        <div className="gc-set-teams">
          {(['away', 'home'] as const).map((side) => (
            <label key={side} className="gc-set-team">
              <input placeholder="TEAM NAME" enterKeyHint="done" aria-label={`${side === 'away' ? '客隊隊名' : '主隊隊名'}（最多 ${TEAM_MAX} 個字）`} {...team(side)} />
              <span className={side}>{side === 'away' ? 'AWAY' : 'HOME'}</span>
            </label>
          ))}
        </div>

        <div className="gc-set-to">
          <Bars n={b.timeouts} />
          <div className="gc-set-step">
            <button onClick={() => setTimeouts(Math.max(0, b.timeouts - 1))} disabled={b.timeouts <= 0} aria-label="暫停次數減一">−</button>
            <span>暫停次數</span>
            <button onClick={() => setTimeouts(Math.min(5, b.timeouts + 1))} disabled={b.timeouts >= 5} aria-label="暫停次數加一">+</button>
          </div>
          <Bars n={b.timeouts} />
        </div>

        <div className="gc-set-periods" role="radiogroup" aria-label="目前節次">
          {chips.map((i) => (
            <button
              key={i}
              role="radio"
              aria-checked={b.period === i}
              className={b.period === i ? 'on' : ''}
              onClick={() => b.period !== i && setB((s) => toPeriod(s, i))}
            >
              {periodName(i, b.periods)}
            </button>
          ))}
        </div>
        <div className="gc-set-formats" role="radiogroup" aria-label="賽制">
          {FORMATS.map((f) => (
            <button key={f.n} role="radio" aria-checked={b.periods === f.n} className={b.periods === f.n ? 'on' : ''} onClick={() => setFormat(f.n)}>
              {f.label}
            </button>
          ))}
        </div>

        <div className="gc-set-times">
          <label>
            <span className="gc-set-label">單節時間</span>
            <NumBox
              value={b.minutes}
              label="單節時間（分鐘）"
              onCommit={(v) => {
                if (v < 1 || v > 60) return toast('單節時間請輸入 1–60 分鐘')
                if (v !== b.minutes) setB((s) => toPeriod({ ...s, minutes: v }, s.period))
              }}
            />
            <span className="gc-set-unit">min.</span>
          </label>
          <label>
            <span className="gc-set-label">進攻時間</span>
            <NumBox
              value={b.shot}
              label="進攻時間（秒），0 表示不使用"
              onCommit={(v) => {
                if (v > 99) return toast('進攻時間請輸入 0–99 秒（0 = 不使用）')
                if (v !== b.shot) setB((s) => ({ ...s, shot: v, shotAnchor: clockLeft(s, Date.now()) }))
              }}
            />
            <span className="gc-set-unit">sec.</span>
          </label>
        </div>

        <p className="gc-set-help">
          點比分 +1（長按 −1）・點時間 開始／暫停（長按 重設本節）・點節次 換下一節
          <br />
          點進攻時間 重跑・點暫停條 叫暫停（長按 退回）・點比賽名稱 打開這裡
        </p>
      </section>
    </div>
  )
}

function Bars({ n }: { n: number }) {
  return (
    <div className="gc-set-bars" aria-hidden>
      {n ? Array.from({ length: n }, (_, i) => <i key={i} />) : <span>無</span>}
    </div>
  )
}

/** A white box holding a one- or two-digit number, saved when it loses focus. */
function NumBox({ value, label, onCommit }: { value: number; label: string; onCommit: (v: number) => void }) {
  const [v, setV] = useState(String(value))
  useEffect(() => setV(String(value)), [value])
  const commit = () => {
    if (!/^\d{1,2}$/.test(v)) return setV(String(value))
    onCommit(Number(v))
    setV(String(value))
  }
  return (
    <input
      className="gc-set-num"
      inputMode="numeric"
      enterKeyHint="done"
      maxLength={2}
      value={v}
      aria-label={label}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 2))}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      onBlur={commit}
    />
  )
}

/* ---------- camera ---------- */

type ZoomCaps = { min: number; max: number }

function useCamera(videoRef: RefObject<HTMLVideoElement | null>) {
  const { toast } = useUI()
  const [status, setStatus] = useState<'starting' | 'on' | 'error'>('starting')
  const [message, setMessage] = useState('')
  const [zoom, setZoomState] = useState(1)
  const [zooms, setZooms] = useState<number[]>([1, 2])
  const stream = useRef<MediaStream | null>(null)
  const lens = useRef<{ main?: string; wide?: string; current?: string }>({})
  const hw = useRef<ZoomCaps | null>(null)
  /** extra zoom done by cropping, where the camera can't zoom itself */
  const digital = useRef(1)
  /** bumped on each fresh start and on leaving, so a camera that opens late is let go */
  const gen = useRef(0)

  const close = () => {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
  }

  const open = useCallback(async (deviceId?: string, my = gen.current) => {
    close()
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no mediaDevices'), { name: 'NoMediaDevices' })
    const s = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30 },
      },
    })
    if (my !== gen.current) {
      s.getTracks().forEach((t) => t.stop())
      return
    }
    stream.current = s
    const track = s.getVideoTracks()[0]
    lens.current.current = track.getSettings().deviceId
    const caps = track.getCapabilities?.() as (MediaTrackCapabilities & { zoom?: ZoomCaps }) | undefined
    hw.current = caps?.zoom && caps.zoom.max > caps.zoom.min ? caps.zoom : null
    const v = videoRef.current
    if (v) {
      v.srcObject = s
      await v.play().catch(() => {})
    }
  }, [videoRef])

  const start = useCallback(async () => {
    const my = ++gen.current
    setStatus('starting')
    try {
      await open(undefined, my)
      if (my !== gen.current) return
      lens.current.main = lens.current.current
      // an ultra-wide lens (iPhone: "Back Ultra Wide Camera") gives the .5 button
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [])
      lens.current.wide = devices.find((d) => d.kind === 'videoinput' && /ultra ?wide|超廣角/i.test(d.label))?.deviceId
      const half = (hw.current && hw.current.min <= 0.5) || !!lens.current.wide
      setZooms(half ? [0.5, 1, 2] : [1, 2])
      digital.current = 1
      setZoomState(1)
      setStatus('on')
    } catch (e) {
      console.warn('[賽事錄影] 相機', e)
      if (my !== gen.current) return
      setMessage(cameraProblem(e))
      setStatus('error')
    }
  }, [open])

  useEffect(() => {
    void start()
    return () => {
      gen.current++
      close()
    }
  }, [start])

  // back from the background: the browser may have ended the camera
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) return
      const track = stream.current?.getVideoTracks()[0]
      if (track && track.readyState === 'ended') void open(lens.current.current).catch(() => void start())
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [open, start])

  const setZoom = async (z: number, recording: boolean) => {
    const l = lens.current
    const toWide = z === 0.5 && !(hw.current && hw.current.min <= 0.5) && !!l.wide
    const fromWide = !toWide && !!l.wide && l.current === l.wide
    // swapping lenses blanks the picture for a moment, which would show in the video
    if ((toWide || fromWide) && recording) return toast('錄影中無法切換超廣角鏡頭')
    try {
      if (toWide) {
        if (l.current !== l.wide) await open(l.wide)
        digital.current = 1
      } else {
        if (fromWide) await open(l.main)
        const track = stream.current?.getVideoTracks()[0]
        const h = hw.current
        if (h && track) {
          const applied = Math.min(h.max, Math.max(h.min, z))
          await track.applyConstraints({ advanced: [{ zoom: applied } as MediaTrackConstraintSet] })
          digital.current = Math.max(1, z / applied)
        } else {
          digital.current = Math.max(1, z)
        }
      }
      setZoomState(z)
    } catch (e) {
      console.warn('[賽事錄影] 倍率', e)
      toast('無法切換倍率')
    }
  }

  return { status, message, zoom, zooms, digital, setZoom, retry: () => void start() }
}

function cameraProblem(e: unknown): string {
  const name = (e as Error)?.name
  const inApp = inAppBrowser()
  const ua = navigator.userAgent
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  if (inApp === 'line') return 'LINE 內建瀏覽器不能開相機，請改用 Safari 或 Chrome 開啟 HOOPERALLY。'
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    if (iOS) return '相機權限被拒絕。\n請到 iPhone「設定 › App › Safari › 相機」改成「詢問」或「允許」，再試一次。'
    return '相機權限被拒絕。\n請點網址列左邊的圖示允許相機，再試一次。'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '找不到相機。'
  if (name === 'NotReadableError' || name === 'AbortError') return '相機正被其他 App 使用，請先關掉再試。'
  if (name === 'NoMediaDevices') return inApp ? '這個 App 的內建瀏覽器不能開相機，請改用 Safari 或 Chrome。' : '這個網址無法使用相機（需要 https 連線）。'
  return `相機無法啟動（${name || '未知錯誤'}）。`
}

/* ---------- recording ---------- */

type Phase = 'idle' | 'arming' | 'recording' | 'saving' | 'review'

interface Clip {
  blob: Blob
  url: string
  type: string
  ext: string
  name: string
  saved: boolean
  /** left over from a visit that ended without saving */
  recovered: boolean
}

type Recorder = ReturnType<typeof useRecorder>

function useRecorder(canvasRef: RefObject<HTMLCanvasElement | null>) {
  const { toast, confirm } = useUI()
  const [phase, setPhase] = useState<Phase>('idle')
  const [seconds, setSeconds] = useState(0)
  const [clip, setClip] = useState<Clip | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const mic = useRef<MediaStream | null>(null)
  const tick = useRef<number | undefined>(undefined)
  const clipRef = useRef<Clip | null>(null)
  useLayoutEffect(() => {
    clipRef.current = clip
  })

  const makeClip = (parts: Blob[], type: string, startedAt: number, recovered: boolean): Clip | null => {
    const blob = new Blob(parts, { type })
    if (!blob.size) return null
    const ext = type.includes('mp4') ? 'mp4' : 'webm'
    const d = new Date(startedAt)
    const p = (n: number) => String(n).padStart(2, '0')
    const name = `hooperally-game-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${ext}`
    return { blob, url: URL.createObjectURL(blob), type, ext, name, saved: false, recovered }
  }

  // a recording the last visit never saved (the tab was closed or crashed): offer it back
  useEffect(() => {
    let dead = false
    readClip()
      .then((c) => {
        if (dead || !c || recorder.current) return
        const found = makeClip(c.parts, c.type, c.startedAt, true)
        if (!found) return
        setClip(found)
        setPhase('review')
      })
      .catch(() => {})
    return () => {
      dead = true
    }
  }, [])

  const stop = useCallback(() => {
    const r = recorder.current
    if (r && r.state !== 'inactive') {
      setPhase('saving')
      r.stop()
    }
  }, [])

  // the camera stops when the page goes to the background, so the recording does too
  useEffect(() => {
    const hidden = () => document.hidden && stop()
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [stop])
  // leaving the page ends the recording; what was stored is offered back next time
  useEffect(
    () => () => {
      const r = recorder.current
      if (r) {
        r.onstop = null
        if (r.state !== 'inactive') r.stop()
      }
      clearTimeout(tick.current)
      mic.current?.getTracks().forEach((t) => t.stop())
      if (clipRef.current) URL.revokeObjectURL(clipRef.current.url)
    },
    [],
  )

  const start = async () => {
    if (phase !== 'idle') return
    const canvas = canvasRef.current
    if (!canRecord() || !canvas) {
      await confirm({
        title: '無法錄影',
        message: inAppBrowser() ? '這個 App 的內建瀏覽器不支援錄影，請改用 Safari 或 Chrome 開啟 HOOPERALLY。' : '這個瀏覽器不支援錄影，請更新瀏覽器，或改用 Safari / Chrome。',
        confirmText: '知道了',
        alert: true,
      })
      return
    }
    setPhase('arming')
    try {
      mic.current = await getMic()
    } catch (e) {
      console.warn('[賽事錄影] 麥克風', e)
      const go = await confirm({ title: '無法使用麥克風', message: '要錄沒有聲音的影片嗎？', confirmText: '只錄畫面' })
      if (!go) return setPhase('idle')
    }

    const stream = canvas.captureStream(30)
    mic.current?.getAudioTracks().forEach((t) => stream.addTrack(t))
    const type = pickVideoType()
    let r: MediaRecorder
    try {
      r = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: BITRATE, audioBitsPerSecond: 128_000 })
    } catch {
      mic.current?.getTracks().forEach((t) => t.stop())
      mic.current = null
      setPhase('idle')
      toast('這個瀏覽器無法錄影')
      return
    }
    const mime = (type || 'video/webm').split(';')[0]
    const startedAt = Date.now()

    // pieces go to disk as they arrive; if that stops working, the rest stays in memory
    let toDisk = await beginClip(mime).then(() => true, () => false)
    const usedDisk = toDisk
    const inMemory: Blob[] = []
    let writing = Promise.resolve()
    r.ondataavailable = (e) => {
      const piece = e.data
      if (!piece.size) return
      writing = writing.then(async () => {
        if (toDisk) {
          try {
            await addChunk(piece)
            return
          } catch {
            toDisk = false
          }
        }
        inMemory.push(piece)
      })
    }
    r.onstop = async () => {
      recorder.current = null
      clearTimeout(tick.current)
      mic.current?.getTracks().forEach((t) => t.stop())
      mic.current = null
      await writing
      const stored = usedDisk ? await readClip().catch(() => null) : null
      const type2 = (r.mimeType || mime).split(';')[0]
      const done = makeClip([...(stored?.parts ?? []), ...inMemory], type2, startedAt, false)
      if (!done) {
        setPhase('idle')
        toast('錄影失敗，請再試一次')
        return
      }
      setClip(done)
      setPhase('review')
    }
    recorder.current = r
    r.start(2000)
    setSeconds(0)
    setPhase('recording')
    navigator.vibrate?.(30)
    const t0 = performance.now()
    const step = () => {
      setSeconds(Math.floor((performance.now() - t0) / 1000))
      tick.current = window.setTimeout(step, 250)
    }
    step()
  }

  const close = () => {
    if (clip) URL.revokeObjectURL(clip.url)
    setClip(null)
    setPhase('idle')
    void clearClip().catch(() => {})
  }
  const discard = async () => {
    if (clip && !clip.saved && !(await confirm({ title: '刪除這段錄影？', message: '刪除後影片無法復原。', confirmText: '刪除', danger: true }))) return
    close()
  }

  const save = () => {
    if (!clip) return
    const file = new File([clip.blob], clip.name, { type: clip.type })
    const mark = () => setClip((c) => (c ? { ...c, saved: true } : c))
    // straight from the tap: the share sheet needs the user's gesture
    if (navigator.canShare?.({ files: [file] })) {
      navigator.share({ files: [file] }).then(mark, (e: unknown) => {
        if ((e as Error)?.name !== 'AbortError') {
          download(clip.url, clip.name)
          mark()
        }
      })
      return
    }
    download(clip.url, clip.name)
    mark()
    toast('影片已下載')
  }

  return { phase, seconds, clip, start: () => void start(), stop, save, discard: () => void discard(), close }
}

/** The microphone as it is: a game's sound (crowd, whistle, ball) shouldn't be cleaned up like speech. */
async function getMic(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no mediaDevices'), { name: 'NoMediaDevices' })
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
  } catch (e) {
    const name = (e as Error)?.name
    if (name === 'NotAllowedError' || name === 'SecurityError') throw e
    return navigator.mediaDevices.getUserMedia({ audio: true })
  }
}

function download(url: string, name: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

function Review({ rec }: { rec: Recorder }) {
  const clip = rec.clip!
  const shareable = typeof navigator !== 'undefined' && !!navigator.canShare
  const mb = Math.max(1, Math.round(clip.blob.size / 1_048_576))
  return (
    <div className="sheet-backdrop gc-review-backdrop" onClick={rec.discard}>
      <div className="sheet cb-review gc-review" role="dialog" aria-modal="true" aria-labelledby="gc-review-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="gc-review-title">{clip.recovered ? '上次沒存的比賽錄影' : '比賽錄影'}</h2>
        <video className="cb-review-video" src={clip.url} controls playsInline preload="metadata" />
        <p className="cb-review-hint">
          {mb} MB{shareable && clip.ext === 'mp4' ? '・在分享選單選「儲存影片」就會存進照片，也可以直接傳到 LINE 群組。' : ''}
        </p>
        <button className="btn btn-primary btn-block" onClick={rec.save}>
          {clip.saved ? '再存／分享一次' : shareable ? '儲存／分享' : '下載影片'}
        </button>
        <button className="btn btn-ghost btn-block" onClick={clip.saved ? rec.close : rec.discard}>
          {clip.saved ? '完成' : '刪除'}
        </button>
      </div>
    </div>
  )
}

/* ---------- page bits ---------- */

/** A black page: the browser's bars and the overscroll match the camera. */
function useDarkChrome() {
  useLayoutEffect(() => {
    const root = document.documentElement
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    const prev = { root: root.style.background, body: document.body.style.background, theme: meta?.content }
    root.style.background = '#000'
    document.body.style.background = '#000'
    if (meta) meta.content = '#000000'
    return () => {
      root.style.background = prev.root
      document.body.style.background = prev.body
      if (meta && prev.theme) meta.content = prev.theme
    }
  }, [])
}

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const f = () => setOn(m.matches)
    m.addEventListener('change', f)
    f()
    return () => m.removeEventListener('change', f)
  }, [query])
  return on
}

const RotateIcon = () => (
  <svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="17" y="6" width="22" height="38" rx="4" />
    <path d="M8 34a20 20 0 0 0 16 16" />
    <path d="M8 44v-10h10" />
    <rect x="22" y="38" width="28" height="12" rx="3" opacity=".45" />
  </svg>
)
