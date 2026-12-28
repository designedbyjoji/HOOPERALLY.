import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../components/ui'
import { IconBack } from '../components/Icons'
import { inAppBrowser } from '../lib/auth'
import { canRecord, pickVideoType } from '../lib/tacticVideo'
import { buzz, useWakeLock } from '../lib/gameClock'
import { addChunk, beginClip, clearClip, readClip, saveMarks } from '../lib/clipStore'
import { ClipReview } from './GameCamReview'
import type { Clip } from './GameCamReview'
import {
  BUG_STYLES, TEAM_COLORS, FRAME, PANEL_PAD, TEAM_MAX, asPanel, bugBox, bugHits, bugSize, clockLeft, drawFrame, fontsChanged, hasSavedBug, loadBug,
  nextPeriod, overlayKey, paintOverlay, paintPanel, pause, periodName, resetShot, saveBug, shotEnd, shotOn, swapSides, toPeriod, toggleClock,
} from '../lib/scorebug'
import type { Brand, Bug, Periods, Show, Side } from '../lib/scorebug'
import wordmarkSvg from '../assets/HOOPERALLY..svg'
import dbjSvg from '../assets/DBJ.svg'
import { WordmarkLoader } from '../components/Loader'
import { cleanClips, hasGameClip, latestVideo, pickVideo, removeClip } from '../lib/gameClip'
import type { NativeClip } from '../lib/gameClip'
import { ScreenOrientation } from '@capacitor/screen-orientation'
import { camPlugin, dropRec, hasGameCam, loadQuality, loadRec, saveQuality, saveRec } from '../lib/gameCam'
import type { Quality, QualityState, RecState } from '../lib/gameCam'
import { dropProject, loadProject, newProject, saveProject } from '../lib/gameEdit'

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
/** how long a team's −N button stays (in place of its +1) after points are added */
const UNDO_MS = 4000
const BITRATE = 6_000_000

const mmss = (s: number) => {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

export function GameCam() {
  // in the app the camera shows behind the page: the page is see-through there
  useDarkChrome(hasGameCam)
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
  const pageRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  // the page slides in first: the camera (and the heavy work that comes with it) starts once it's in,
  // so the slide stays smooth
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    const el = pageRef.current
    const done = () => setSettled(true)
    if (!el || !el.getAnimations?.().length) return done()
    const end = (e: AnimationEvent) => e.target === el && done()
    el.addEventListener('animationend', end)
    el.addEventListener('animationcancel', end)
    const t = window.setTimeout(done, 600)
    return () => {
      el.removeEventListener('animationend', end)
      el.removeEventListener('animationcancel', end)
      clearTimeout(t)
    }
  }, [])
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const panelRef = useRef<HTMLCanvasElement>(null)
  const liveRef = useRef(false)
  // while the recording is being reviewed: screens of the phone's own (trimmer, share menu) may cut the
  // camera off for a while, and reopening it then would fight them
  const reviewRef = useRef(false)
  const cam = useCam(videoRef, liveRef, reviewRef, stageRef, settled)
  const rec = useRec(canvasRef)
  // the scorebug goes to the app's camera only once it's on (not while the page slides in)
  const camOn = useRef(false)
  useLayoutEffect(() => {
    camOn.current = cam.status === 'on'
    liveRef.current = rec.phase === 'recording'
    reviewRef.current = rec.phase === 'review'
  })

  // recording ended (stop, back, or the app sent to the background): the game clock stops with it,
  // and the picture comes back if ending the microphone cut the camera off
  const lastPhase = useRef(rec.phase)
  const revive = cam.revive
  useEffect(() => {
    const was = lastPhase.current
    lastPhase.current = rec.phase
    if (was === 'recording' && rec.phase !== 'recording') setB((s) => pause(s, Date.now()))
    // the app's camera rests while the recording is reviewed (and comes back with `revive` after)
    if (hasGameCam && rec.phase === 'review') void camPlugin.pause()
    if (rec.phase !== 'review' && rec.phase !== 'idle') return
    const t = window.setTimeout(revive, 600)
    return () => clearTimeout(t)
  }, [rec.phase, revive])

  useNativeViewport()

  // the zoom dial shows while the zoom is being turned, and a moment after
  const [dial, setDial] = useState(false)
  const dialTimer = useRef<number | undefined>(undefined)
  const showDial = useCallback((keep: boolean) => {
    clearTimeout(dialTimer.current)
    setDial(true)
    if (!keep) dialTimer.current = window.setTimeout(() => setDial(false), 1200)
  }, [])
  useEffect(() => () => clearTimeout(dialTimer.current), [])

  // two fingers on the picture: pinch to zoom
  const pinch = useRef<{ pts: Map<number, { x: number; y: number }>; base: number; z: number }>({ pts: new Map(), base: 0, z: 1 })
  const spread = () => {
    const [a, c] = [...pinch.current.pts.values()]
    return Math.hypot(a.x - c.x, a.y - c.y)
  }
  const pinchDown = (e: ReactPointerEvent) => {
    if (cam.status !== 'on' || (e.target as HTMLElement).closest('.gc-hits')) return
    const p = pinch.current
    p.pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (p.pts.size === 2) {
      p.base = spread()
      p.z = cam.zoom
    }
  }
  const pinchMove = (e: ReactPointerEvent) => {
    const p = pinch.current
    if (!p.pts.has(e.pointerId)) return
    p.pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (p.pts.size === 2 && p.base > 0) {
      showDial(true)
      cam.zoomTo(p.z * (spread() / p.base))
    }
  }
  const pinchUp = (e: ReactPointerEvent) => {
    const p = pinch.current
    if (!p.pts.delete(e.pointerId)) return
    if (p.pts.size < 2 && p.base) {
      p.base = 0
      showDial(false)
    }
  }

  // draw 30 times a second (as the camera sends and the recording keeps: the screen's 60 would only
  // double the work and the heat); the scorebug reads the latest state straight from the ref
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
    let last = 0
    // the app's camera: the canvas holds only the brand mark and the scorebug (the camera shows through
    // it), and the app gets them as pictures to lay over what it records
    // drawn again at the recording's own size (sharp in 4K), only the box each sits in
    let painted = ''
    let pushed = ''
    let sending = false
    let brandSent = false
    let sentFor = ''
    const cut = document.createElement('canvas')
    const cctx = cut.getContext('2d')!
    /** what `paint` draws (for the whole frame), only its x, y, w, h part, as base64 PNG */
    const part = (x: number, y: number, w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) => {
      cut.width = w
      cut.height = h
      cctx.setTransform(1, 0, 0, 1, -x, -y)
      paint(cctx)
      cctx.setTransform(1, 0, 0, 1, 0, 0)
      return cut.toDataURL('image/png').split(',')[1] ?? ''
    }
    const sendBrand = () => {
      brandSent = true
      const { w: W, h: H } = recSize
      // the brand mark's corner, top right (scorebug.ts drawBrand)
      const x = Math.floor(W * 0.74)
      const w = W - x
      const h = Math.ceil(W * 0.065)
      const png = part(x, 0, w, h, (ctx) => paintOverlay(ctx, brand, null, 0, W, H))
      void camPlugin.brand({ png, x, y: 0, frameH: H }).catch(() => (brandSent = false))
    }
    const sendBug = (cur: Bug, t: number, key: string) => {
      sending = true
      pushed = key
      const { w: W, h: H } = recSize
      const box = bugBox(cur, W, H)
      // room round it for its shadow and the three's panel
      const m = box.h * 0.35
      const x = Math.max(0, Math.floor(box.x - m))
      const y = Math.max(0, Math.floor(box.y - m))
      const w = Math.min(W, Math.ceil(box.x + box.w + m)) - x
      const h = Math.min(H, Math.ceil(box.y + box.h + m)) - y
      const png = part(x, y, w, h, (ctx) => paintOverlay(ctx, null, cur, t, W, H))
      void camPlugin.overlay({ png, x, y, frameH: H }).catch(() => (pushed = '')).finally(() => (sending = false))
    }
    const frame = (now = performance.now()) => {
      raf = requestAnimationFrame(frame)
      // a frame every 1/30 s, give or take the screen's own beat
      if (now - last < 1000 / 30 - 4) return
      last = now
      const t = Date.now()
      if (hasGameCam) {
        const cur = bugRef.current
        const ready = brand.wordmark.complete && brand.credit.complete
        const key = overlayKey(cur, t)
        if (key + ready !== painted) {
          painted = key + ready
          paintOverlay(ctx, brand, cur, t, FRAME.w, FRAME.h)
        }
        // the quality changed: both again, at the new size
        const size = `${recSize.w}x${recSize.h}`
        if (size !== sentFor) {
          sentFor = size
          brandSent = false
          pushed = ''
        }
        if (camOn.current) {
          if (ready && !brandSent) sendBrand()
          if (key !== pushed && !sending) sendBug(cur, t, key)
        }
      } else drawFrame(ctx, videoRef.current, cam.digital.current, brand, bugRef.current, t)
      // the big scorebug under the picture (phone upright), at its own size on the screen
      const pc = panelRef.current
      if (pc && pc.clientWidth) {
        // 2× is sharp enough for the scorebug, and a third fewer pixels than 3×
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const w = Math.round(pc.clientWidth * dpr)
        const h = Math.round(pc.clientHeight * dpr)
        if (pc.width !== w || pc.height !== h) {
          pc.width = w
          pc.height = h
        }
        paintPanel(pc, asPanel(bugRef.current), t)
      }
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
      const se = shotOn(cur) ? shotEnd(cur) : 0
      if (left > 0 && !(se > 0 && left <= se)) return
      const stopped = { ...cur, left: left <= 0 ? 0 : se, endAt: null }
      bugRef.current = stopped
      setB((s) => (s.endAt === null ? s : { ...s, left: stopped.left, endAt: null }))
      buzz()
    }, 50)
    return () => clearInterval(id)
  }, [running])

  const name = (side: Side) => b[side].trim() || (side === 'away' ? 'AWAY' : 'HOME')
  // the points just added, per team, newest last: the −N button (in the +1's place) takes them back one by one,
  // and goes away a few seconds after the last add or undo
  const [undo, setUndo] = useState<Record<Side, number[]>>({ away: [], home: [] })
  const undoTimers = useRef<Record<Side, number | undefined>>({ away: undefined, home: undefined })
  useEffect(() => () => Object.values(undoTimers.current).forEach((t) => clearTimeout(t)), [])
  const keepUndo = (side: Side) => {
    clearTimeout(undoTimers.current[side])
    undoTimers.current[side] = window.setTimeout(() => setUndo((u) => ({ ...u, [side]: [] })), UNDO_MS)
  }
  const clearUndo = () => {
    Object.values(undoTimers.current).forEach((t) => clearTimeout(t))
    setUndo({ away: [], home: [] })
  }
  const score = (side: Side, d: number) => {
    setB((s) => ({ ...s, score: { ...s.score, [side]: Math.max(0, s.score[side] + d) }, timeoutBy: null }))
    navigator.vibrate?.(d === 3 ? [20, 40, 20, 40, 20] : d === 2 ? [20, 40, 20] : d > 0 ? 15 : [30, 40, 30])
    if (d > 0) {
      setUndo((u) => ({ ...u, [side]: [...u[side], d] }))
      keepUndo(side)
    }
  }
  const undoScore = (side: Side) => {
    const d = undo[side].at(-1)
    if (!d) return
    setB((s) => ({ ...s, score: { ...s.score, [side]: Math.max(0, s.score[side] - d) } }))
    setUndo((u) => ({ ...u, [side]: u[side].slice(0, -1) }))
    navigator.vibrate?.([30, 40, 30])
    keepUndo(side) // stay up a moment longer in case of several extra taps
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
    setB((s) => ({
      ...pause(s, Date.now()),
      used: { ...s.used, [side]: used },
      // the bar and the block say TIMEOUT for that team until play goes on
      timeoutBy: d === 1 ? side : s.timeoutBy === side ? null : s.timeoutBy,
    }))
    navigator.vibrate?.(d === 1 ? 15 : [30, 40, 30])
    toast(d === 1 ? `${name(side)} 暫停，剩 ${b.timeouts - used} 次` : `${name(side)} 退回一次暫停`)
  }
  const resetGame = async () => {
    if (await confirm({ title: '重設比賽？', message: '比分、節次、時間與暫停次數都會重來，隊名和賽制會保留。', confirmText: '重設', danger: true })) {
      setB((s) => toPeriod({ ...s, score: { away: 0, home: 0 }, used: { away: 0, home: 0 } }, 0))
      clearUndo()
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

  // 精華: the last few seconds before the tap become a short clip once recording ends
  const markHighlight = () => {
    const n = rec.mark()
    if (!n) return
    navigator.vibrate?.(20)
    toast(`已標記精華 ${n}`)
  }

  // 匯入: a game video from the library, to pick its 精華 (and score it) at leisure. The button shows
  // the newest video's picture once the library may be read
  const [thumb, setThumb] = useState<{ image: string | null; status: 'ok' | 'ask' | 'denied' } | null>(null)
  const [importing, setImporting] = useState<number | null>(null)
  const refreshThumb = useCallback(() => {
    if (hasGameClip) void latestVideo().then(setThumb, () => {})
  }, [])
  useEffect(() => {
    if (rec.phase !== 'idle' || !settled) return
    refreshThumb()
    const onShow = () => !document.hidden && refreshThumb()
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [rec.phase, refreshThumb, settled])

  // the camera page opens with nothing of the app's own in use but the last import's video: whatever
  // else earlier visits left (cuts, imports, made before a crash) is cleared away
  useEffect(() => {
    const keep = loadProject()?.video.path
    void cleanClips(keep ? [keep] : [])
  }, [])

  const importVideo = async () => {
    if (importing !== null) return
    // always a new video: the last edit (its copy of the video may be gone by now) is let go once one is picked
    const old = loadProject()
    // asked here, once: then the button can show the newest video
    if (thumb?.status === 'ask') setThumb(await latestVideo(true).catch(() => thumb))
    let v
    try {
      v = await pickVideo((d) => setImporting(d))
    } catch (e) {
      toast((e as Error)?.message || '無法匯入這段影片')
      return
    } finally {
      setImporting(null)
    }
    if (!v) return
    if (old) {
      void removeClip(old.video)
      dropProject()
    }
    // the scorebug as the last video had it: the next video is usually the same game
    saveProject(newProject(v, old))
    nav('/gamecam/edit')
  }

  const startRec = () => {
    if (cam.status !== 'on') return toast('相機還沒開啟')
    rec.start()
  }

  const box = bugBox(b)
  // upright, the big scorebug to score with is always the classic card: the others are too small to tap
  const panelB = asPanel(b)
  const size = bugSize(panelB)
  const live = rec.phase === 'recording'
  const hitProps = {
    b,
    running,
    name,
    onScore: score,
    onClock: tapClock,
    onClockHold: () => setB((s) => toPeriod(s, s.period)),
    onPeriod: tapPeriod,
    onShot: () => {
      setB((s) => resetShot(s, Date.now()))
      navigator.vibrate?.(15)
    },
    onTimeout: timeout,
    onSettings: () => setSettings(true),
  }

  return (
    <div ref={pageRef} className={'gc-page' + (portrait ? ' tall' : '') + (hasGameCam && cam.status === 'on' ? ' see-through' : '')} style={{ ['--away' as string]: b.colors.away, ['--home' as string]: b.colors.home }}>
      <div ref={stageRef} className="gc-stage" onPointerDown={pinchDown} onPointerMove={pinchMove} onPointerUp={pinchUp} onPointerCancel={pinchUp}>
        <canvas ref={canvasRef} className="gc-canvas" aria-label="相機畫面與計分條" role="img" />
        <div
          className="gc-hits"
          style={{ left: `${(box.x / FRAME.w) * 100}%`, top: `${(box.y / FRAME.h) * 100}%`, width: `${(box.w / FRAME.w) * 100}%`, height: `${(box.h / FRAME.h) * 100}%` }}
        >
          <BugHits {...hitProps} />
        </div>
        {!portrait && (
          <ScorePad
            side={b.style === 'stack'}
            name={name}
            onScore={score}
            undo={undo}
            onUndo={undoScore}
            style={
              b.style === 'stack'
                ? { right: `${(1 - box.x / FRAME.w) * 100}%`, top: `${((box.y + box.h / 2) / FRAME.h) * 100}%`, translate: '0 -50%' }
                : { left: `${((box.x + box.w / 2) / FRAME.w) * 100}%`, width: `${(box.w / FRAME.w) * 100}%`, bottom: `${(1 - box.y / FRAME.h) * 100}%`, translate: '-50% 0' }
            }
          />
        )}
      </div>
      {portrait && <ScorePad name={name} onScore={score} undo={undo} onUndo={undoScore} tall />}
      {/* phone upright: the picture is small, so a big scorebug under it to score with */}
      {portrait && (
        <div className="gc-panel" style={{ aspectRatio: `${size.w + PANEL_PAD * 2} / ${size.h + PANEL_PAD * 2}` }}>
          <canvas ref={panelRef} aria-hidden />
          <div
            className="gc-hits"
            style={{
              left: `${(PANEL_PAD / (size.w + PANEL_PAD * 2)) * 100}%`,
              top: `${(PANEL_PAD / (size.h + PANEL_PAD * 2)) * 100}%`,
              width: `${(size.w / (size.w + PANEL_PAD * 2)) * 100}%`,
              height: `${(size.h / (size.h + PANEL_PAD * 2)) * 100}%`,
            }}
          >
            <BugHits {...hitProps} b={panelB} />
          </div>
        </div>
      )}
      {/* the camera's own picture: in the page (some browsers send no frames otherwise) but unseen */}
      {!hasGameCam && <video ref={videoRef} className="gc-src" playsInline muted autoPlay aria-hidden />}

      <button className="gc-back" onClick={() => void back()} aria-label="返回">
        <IconBack width={26} height={26} />
      </button>

      {cam.status === 'error' && (
        <div className="gc-msg" role="alert">
          <p>{cam.message}</p>
          <button className="btn btn-primary" onClick={cam.retry}>再試一次</button>
        </div>
      )}

      {/* the app's camera: HD / 4K and 30 / 60, top centre as in the phone's camera (the recording's time there while it runs) */}
      {cam.quality && cam.setQuality && cam.status === 'on' && rec.phase === 'idle' && (
        <div className="gc-quality" role="group" aria-label="錄影畫質">
          <button type="button" onClick={() => cam.setQuality?.({ res: cam.quality?.res === '4k' ? 'hd' : '4k', fps: cam.quality?.fps ?? 30 })} aria-label={`解析度 ${cam.quality.res === '4k' ? '4K' : 'HD'}，點一下切換`}>
            {cam.quality.res === '4k' ? '4K' : 'HD'}
          </button>
          <i aria-hidden />
          <button type="button" onClick={() => cam.setQuality?.({ res: cam.quality?.res ?? 'hd', fps: cam.quality?.fps === 60 ? 30 : 60 })} aria-label={`每秒 ${cam.quality.fps} 格，點一下切換`}>
            {cam.quality.fps}
          </button>
        </div>
      )}

      {live && (
        <div className="gc-rec-time" role="status" aria-live="off">
          <i aria-hidden /> {mmss(rec.seconds)}
        </div>
      )}

      {/* 匯入: bottom left, as the phone's camera keeps its last picture */}
      {hasGameClip && rec.phase === 'idle' && (
        <button type="button" className="gc-lib" onClick={() => void importVideo()} aria-label="從相簿選比賽影片，重看、挑精華">
          {thumb?.image ? (
            <img src={thumb.image} alt="" />
          ) : (
            <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="3" y="4" width="18" height="16" rx="3" /><path d="m10 9.5 4.5 2.5-4.5 2.5z" fill="currentColor" />
            </svg>
          )}
        </button>
      )}

      <button ref={bugBtn} className={'gc-bug-btn' + (hasGameClip ? ' by-lib' : '')} onClick={() => setSettings(true)}>
        <IconBack width={20} height={20} />
        <span>SCOREBUG</span>
      </button>

      <div className="gc-shutter">
        {cam.status === 'on' && (
          <ZoomControl tall={portrait} zoom={cam.zoom} range={cam.range} presets={cam.presets} dial={dial} onZoom={cam.zoomTo} onDial={showDial} />
        )}
        <button
          className={'gc-rec' + (live ? ' live' : '')}
          onClick={live ? rec.stop : startRec}
          disabled={rec.phase === 'arming' || rec.phase === 'saving'}
          aria-label={live ? `停止錄影（${mmss(rec.seconds)}）` : '開始錄影'}
        >
          <span className="gc-rec-dot" aria-hidden />
        </button>
        {live && (
          <button type="button" className="gc-mark" onClick={markHighlight} aria-label={`標記精華${rec.markCount ? `（已標記 ${rec.markCount} 個）` : ''}`}>
            <span>精華</span>
            {rec.markCount > 0 && <b>{rec.markCount}</b>}
          </button>
        )}
      </div>

      {importing !== null && (
        <div className="gc-msg">
          <WordmarkLoader label={`匯入影片中${importing > 0 ? ` ${Math.round(importing * 100)}%` : ''}`} />
        </div>
      )}

      {rec.phase === 'saving' && (
        <div className="gc-msg">
          <WordmarkLoader label="影片處理中" />
        </div>
      )}

      <BugSettings
        open={settings}
        b={b}
        setB={setB}
        origin={bugBtn}
        onClose={closeSettings}
        onReset={() => void resetGame()}
        onSwap={() => {
          setB(swapSides)
          clearUndo()
        }}
      />

      {rec.phase === 'review' && rec.clip && (
        <ClipReview clip={rec.clip} names={{ game: b.game, away: b.away, home: b.home }} onSave={rec.save} onSaved={rec.markSaved} onClose={rec.close} onDiscard={rec.discard} />
      )}
    </div>
  )
}

/** 0.5 → ".5", 0.75 → ".8", 1 → "1", 1.43 → "1.4" (as the phone's camera writes them) */
const zoomText = (z: number) => {
  const r = Math.round(z * 10) / 10
  return r < 1 ? `.${Math.round(r * 10)}` : String(r)
}

/* ---------- zoom: presets, dial, pinch (like the phone's camera app) ---------- */

/** drag this far to double (or halve) the zoom */
const PX_PER_STOP = 90
const DIAL_R = 165
/** degrees of the dial per doubling of the zoom */
const DIAL_DEG = 34
const DIAL_SHOWN = 56
const DIAL_MAJOR = [0.5, 1, 2, 3, 5, 10]

/**
 * The zoom presets beside the record button. Tap one to jump there; press and drag on them to turn a
 * dial for any zoom in between. The preset in use shows the exact zoom. Phone sideways: presets in a
 * column, drag up = closer, the dial arcs left of the button. Upright (`tall`): presets in a row,
 * drag left = closer, the dial arcs above the button.
 */
function ZoomControl({ tall, zoom, range, presets, dial, onZoom, onDial }: {
  tall: boolean
  zoom: number
  range: { min: number; max: number }
  presets: number[]
  dial: boolean
  onZoom: (z: number) => void
  onDial: (keep: boolean) => void
}) {
  const drag = useRef<{ at: number; z: number; moved: boolean; preset: number | null } | null>(null)
  const pos = (e: ReactPointerEvent) => (tall ? e.clientX : e.clientY)
  // the preset the zoom is at or past
  const active = [...presets].reverse().find((p) => zoom >= p - 0.01) ?? presets[0]

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-z]')
    drag.current = { at: pos(e), z: zoom, moved: false, preset: el ? Number(el.dataset.z) : null }
  }
  const move = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    if (!d.moved) {
      if (Math.abs(d.at - pos(e)) < 8) return
      // start turning from here, so the zoom doesn't jump by the dead zone
      d.moved = true
      d.at = pos(e)
    }
    onDial(true)
    onZoom(d.z * 2 ** ((d.at - pos(e)) / PX_PER_STOP))
  }
  const up = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (d.moved) onDial(false)
    else if (d.preset !== null) onZoom(d.preset)
  }

  // the dial's ticks: twelve to each doubling, longer ones (with labels) at the usual zooms
  // the marker points at the button's side of the dial: left (180°) or, upright, up (270°)
  const base = tall ? 270 : 180
  const angle = (v: number) => base + (tall ? 1 : -1) * (Math.log2(v) - Math.log2(zoom)) * DIAL_DEG
  const ticks: { v: number; major: boolean }[] = []
  for (let k = Math.ceil(Math.log2(range.min) * 12); k <= Math.floor(Math.log2(range.max) * 12); k++) ticks.push({ v: 2 ** (k / 12), major: false })
  for (const v of DIAL_MAJOR) if (v >= range.min - 0.001 && v <= range.max + 0.001) ticks.push({ v, major: true })
  const c = DIAL_R + 30
  const at = (deg: number, r: number) => {
    const a = (deg * Math.PI) / 180
    return { x: c + r * Math.cos(a), y: c + r * Math.sin(a) }
  }
  const band = (() => {
    const [r1, r2, a1, a2] = [DIAL_R - 46, DIAL_R + 6, base - DIAL_SHOWN - 4, base + DIAL_SHOWN + 4]
    const p = [at(a1, r2), at(a2, r2), at(a2, r1), at(a1, r1)]
    return `M${p[0].x} ${p[0].y} A${r2} ${r2} 0 0 1 ${p[1].x} ${p[1].y} L${p[2].x} ${p[2].y} A${r1} ${r1} 0 0 0 ${p[3].x} ${p[3].y}Z`
  })()

  return (
    <div className="gc-zoomer" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className={'gc-zoom' + (dial ? ' away' : '')} role="radiogroup" aria-label={`鏡頭倍率，目前 ${zoomText(zoom)} 倍，按住${tall ? '左右' : '上下'}拖曳可微調`}>
        {(tall ? presets : [...presets].reverse()).map((p) => (
          <button
            key={p}
            data-z={p}
            role="radio"
            aria-checked={p === active}
            className={p === active ? 'on' : ''}
            // pointer taps are handled above; this is for the keyboard
            onClick={(e) => e.detail === 0 && onZoom(p)}
            aria-label={`${zoomText(p)} 倍`}
          >
            {p === active ? `${zoomText(zoom)}x` : zoomText(p)}
          </button>
        ))}
      </div>
      <svg className={'gc-dial' + (dial ? ' on' : '')} width={c * 2} height={c * 2} viewBox={`0 0 ${c * 2} ${c * 2}`} aria-hidden>
        <path className="gc-dial-band" d={band} />
        {ticks.map(({ v, major }) => {
          const a = angle(v)
          const off = Math.abs(a - base)
          if (off > DIAL_SHOWN) return null
          const o = 1 - Math.max(0, off - DIAL_SHOWN + 14) / 14
          const p1 = at(a, DIAL_R - 4)
          const p2 = at(a, DIAL_R - (major ? 16 : 10))
          const t = at(a, DIAL_R - 30)
          return (
            <g key={(major ? 'm' : 't') + v} opacity={o}>
              <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} className={major ? 'major' : ''} />
              {major && <text x={t.x} y={t.y}>{zoomText(v)}</text>}
            </g>
          )
        })}
        {tall ? (
          <>
            <path className="gc-dial-mark" d={`M${c - 6} ${c - DIAL_R - 2} l6 10 l6 -10z`} />
            <text className="gc-dial-value up" x={c} y={c - DIAL_R - 16}>{zoomText(zoom)}x</text>
          </>
        ) : (
          <>
            <path className="gc-dial-mark" d={`M${c - DIAL_R - 2} ${c - 6} l10 6 l-10 6z`} />
            <text className="gc-dial-value" x={c - DIAL_R - 10} y={c}>{zoomText(zoom)}x</text>
          </>
        )}
      </svg>
    </div>
  )
}

/* ---------- +1 +2 +3 ---------- */

/**
 * Each team's +1 / +2 / +3 above the scorebug: page buttons, not on the canvas, so they are never in
 * the recording. +3 plays the scorebug's three-pointer. Right after an add, the team's +1 turns into a
 * white −N for a few seconds that takes the last add back.
 */
export function ScorePad({ name, onScore, undo, onUndo, style, tall, side: beside }: {
  name: (s: Side) => string
  onScore: (s: Side, d: number) => void
  /** each team's adds that can still be taken back, newest last */
  undo: Record<Side, number[]>
  onUndo: (s: Side) => void
  style?: CSSProperties
  /** phone upright: a row between the picture and the big scorebug */
  tall?: boolean
  /** the corner block: the two teams one above the other, to its left */
  side?: boolean
}) {
  return (
    <div className={'gc-pad' + (tall ? ' tall' : '') + (beside ? ' beside' : '')} style={style}>
      {(['away', 'home'] as const).map((side) => (
        <div key={side} className={'gc-pad-team ' + side} role="group" aria-label={`${name(side)} 加分`}>
          {[1, 2, 3].map((d) =>
            d === 1 && undo[side].length > 0 ? (
              <button key="undo" className="gc-pad-btn undo" onClick={() => onUndo(side)} aria-label={`${name(side)} 扣回 ${undo[side].at(-1)} 分`}>
                −{undo[side].at(-1)}
              </button>
            ) : (
              <button key={d} className={'gc-pad-btn' + (d === 3 ? ' three' : '')} onClick={() => onScore(side, d)} aria-label={`${name(side)} 加 ${d} 分`}>
                +{d}
              </button>
            ),
          )}
        </div>
      ))}
    </div>
  )
}

/* ---------- the scorebug's tap targets ---------- */

/** Clear buttons over each part of a scorebug (the small one in the picture, or the big one under it). */
export function BugHits({ b, running, name, onScore, onClock, onClockHold, onPeriod, onShot, onTimeout, onSettings }: {
  b: Bug
  running: boolean
  name: (s: Side) => string
  onScore: (s: Side, d: 1 | -1) => void
  onClock: () => void
  onClockHold: () => void
  onPeriod: () => void
  onShot: () => void
  onTimeout: (s: Side, d: 1 | -1) => void
  onSettings: () => void
}) {
  const h = bugHits(b)
  const pct = (r: { left: number; top: number; width: number; height: number }): CSSProperties => ({
    left: `${r.left * 100}%`, top: `${r.top * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%`,
  })
  return (
    <>
      <Hit style={pct(h.away)} label={`${name('away')} ${b.score.away} 分，點一下加 1 分，長按減 1 分`} onTap={() => onScore('away', 1)} onHold={() => onScore('away', -1)} />
      <Hit style={pct(h.home)} label={`${name('home')} ${b.score.home} 分，點一下加 1 分，長按減 1 分`} onTap={() => onScore('home', 1)} onHold={() => onScore('home', -1)} />
      {h.clock && <Hit style={pct(h.clock)} label={running ? '暫停計時，長按重設本節時間' : '開始計時，長按重設本節時間'} onTap={onClock} onHold={onClockHold} />}
      {h.period && <Hit style={pct(h.period)} label={`第 ${periodName(b.period, b.periods)} 節，點一下換下一節`} onTap={onPeriod} />}
      {h.shot && <Hit style={pct(h.shot)} label="進攻時間重跑" onTap={onShot} />}
      {h.awayTO && <Hit style={pct(h.awayTO)} label={`${name('away')} 叫暫停，長按退回`} onTap={() => onTimeout('away', 1)} onHold={() => onTimeout('away', -1)} />}
      {h.homeTO && <Hit style={pct(h.homeTO)} label={`${name('home')} 叫暫停，長按退回`} onTap={() => onTimeout('home', 1)} onHold={() => onTimeout('home', -1)} />}
      {h.game && <Hit style={pct(h.game)} label="SCOREBUG 設定" onTap={onSettings} />}
    </>
  )
}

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

const SHOW_ITEMS: { k: keyof Show; label: string }[] = [
  { k: 'clock', label: '比賽時間' },
  { k: 'period', label: '節次' },
  { k: 'shot', label: '進攻時間' },
  { k: 'timeouts', label: '暫停次數' },
  { k: 'game', label: '比賽名稱' },
]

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
export function BugSettings({ open, b, setB, origin, onClose, onReset, onSwap, onRemove }: {
  open: boolean
  b: Bug
  setB: (f: (b: Bug) => Bug) => void
  /** the button the card opens from (hidden while the card is out) */
  origin: RefObject<HTMLElement | null>
  onClose: () => void
  onReset: () => void
  /** AWAY and HOME trade places: names, colours, scores and timeouts */
  onSwap: () => void
  /** 匯入: the scorebug is optional there, and this takes it off */
  onRemove?: () => void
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
  const setShow = (k: keyof Show, on: boolean) =>
    setB((s) => {
      const t = Date.now()
      // a hidden clock can't be seen running, so it stops; a shot clock coming back starts full
      let next: Bug = { ...s, show: { ...s.show, [k]: on } }
      if (k === 'clock' && !on) next = pause(next, t)
      if ((k === 'shot' || k === 'clock') && on) next = resetShot(next, t)
      return next
    })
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
  // the team whose colour palette is open
  const [palette, setPalette] = useState<Side | null>(null)
  useEffect(() => {
    if (!open) setPalette(null)
  }, [open])

  return (
    <div className="gc-set-backdrop" ref={backdrop} onClick={onClose}>
      <div className="gc-set-dim" ref={dim} aria-hidden />
      <section className="gc-set" ref={card} role="dialog" aria-modal="true" aria-label="SCOREBUG 設定" onClick={(e) => e.stopPropagation()}>
        <header className="gc-set-head">
          <button className="gc-set-back" onClick={onClose} aria-label="收起 SCOREBUG 設定">
            <IconBack />
            <span>SCOREBUG</span>
          </button>
          <div className="gc-set-styles" role="radiogroup" aria-label="SCOREBUG 樣式">
            {BUG_STYLES.map(({ k, label }) => (
              <button key={k} role="radio" aria-checked={b.style === k} className={b.style === k ? 'on' : ''} onClick={() => setB((s) => ({ ...s, style: k }))}>
                {label}
              </button>
            ))}
          </div>
          <button className="gc-set-reset" onClick={onReset}>重設比賽</button>
        </header>

        <input className="gc-set-game" placeholder="GAME NAME" maxLength={24} enterKeyHint="done" aria-label="比賽名稱" {...text('game')} />

        <div className="gc-set-teams">
          {(['away', 'home'] as const).map((side) => (
            <div key={side} className={'gc-set-team ' + side}>
              <input placeholder="TEAM NAME" enterKeyHint="done" aria-label={`${side === 'away' ? '客隊隊名' : '主隊隊名'}（最多 ${TEAM_MAX} 個字）`} {...team(side)} />
              <TeamColor side={side} color={b.colors[side]} open={palette === side} onOpen={(o) => setPalette(o ? side : null)} onPick={(c) => setB((s) => ({ ...s, colors: { ...s.colors, [side]: c } }))} />
            </div>
          ))}
          {/* between the two: AWAY and HOME trade places, scores and timeouts too */}
          <button
            type="button"
            className="gc-set-swap"
            onClick={() => {
              setPalette(null)
              onSwap()
              navigator.vibrate?.(15)
            }}
            aria-label="主客隊互換（隊名、顏色、比分與暫停次數）"
          >
            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4 4-4-4 4-4" />
            </svg>
          </button>
        </div>

        <div className={'gc-set-to' + (b.show.timeouts ? '' : ' off')}>
          <Bars n={b.timeouts} />
          <div className="gc-set-step">
            <button onClick={() => setTimeouts(Math.max(0, b.timeouts - 1))} disabled={b.timeouts <= 0} aria-label="暫停次數減一">−</button>
            <span>暫停次數</span>
            <button onClick={() => setTimeouts(Math.min(5, b.timeouts + 1))} disabled={b.timeouts >= 5} aria-label="暫停次數加一">+</button>
          </div>
          <Bars n={b.timeouts} />
        </div>

        <div className={'gc-set-periods' + (b.show.period ? '' : ' off')} role="radiogroup" aria-label="目前節次">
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
        <div className={'gc-set-formats' + (b.show.period ? '' : ' off')} role="radiogroup" aria-label="賽制">
          {FORMATS.map((f) => (
            <button key={f.n} role="radio" aria-checked={b.periods === f.n} className={b.periods === f.n ? 'on' : ''} onClick={() => setFormat(f.n)}>
              {f.label}
            </button>
          ))}
        </div>

        <div className="gc-set-times">
          <label className={b.show.clock ? '' : 'off'}>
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
          <label className={shotOn(b) ? '' : 'off'}>
            <span className="gc-set-label">進攻時間</span>
            <NumBox
              value={b.shot}
              label="進攻時間（秒）"
              onCommit={(v) => {
                if (v < 1 || v > 99) return toast('進攻時間請輸入 1–99 秒')
                if (v !== b.shot) setB((s) => ({ ...s, shot: v, shotAnchor: clockLeft(s, Date.now()) }))
              }}
            />
            <span className="gc-set-unit">sec.</span>
          </label>
        </div>

        <div className="gc-set-show" role="group" aria-label="SCOREBUG 顯示項目">
          <span className="gc-set-label">顯示項目</span>
          {/* phone upright: one row that scrolls sideways */}
          <div className="gc-set-show-row">
            {SHOW_ITEMS.map(({ k, label }) => {
              // the shot clock runs with the game clock, so it goes when the clock does
              const blocked = k === 'shot' && !b.show.clock
              const on = b.show[k] && !blocked
              return (
                <button
                  key={k}
                  aria-pressed={on}
                  className={on ? 'on' : ''}
                  disabled={blocked}
                  title={blocked ? '進攻時間需要比賽時間' : undefined}
                  onClick={() => setShow(k, !b.show[k])}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>
        {onRemove && <button className="gc-set-reset gc-set-remove" onClick={onRemove}>不加 SCOREBUG</button>}
      </section>
    </div>
  )
}

/**
 * A team's AWAY / HOME tag in its colour: tapping it opens the palette under it (the preset colours
 * and a custom one); a pick goes on the scorebug at once and closes it, as does a tap elsewhere.
 */
function TeamColor({ side, color, open, onOpen, onPick }: {
  side: Side
  color: string
  open: boolean
  onOpen: (open: boolean) => void
  onPick: (c: string) => void
}) {
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && onOpen(false)
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      onOpen(false)
    }
    document.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [open, onOpen])
  const name = side === 'away' ? '客隊' : '主隊'
  const preset = TEAM_COLORS.some((t) => t.c === color)
  return (
    <div className={'gc-set-color ' + side} ref={wrap}>
      <button className="gc-set-tag" style={{ color }} aria-expanded={open} aria-label={`${name}顏色`} onClick={() => onOpen(!open)}>
        <i style={{ background: color }} aria-hidden />
        {side === 'away' ? 'AWAY' : 'HOME'}
      </button>
      {open && (
        <div className="gc-set-palette" role="radiogroup" aria-label={`${name}顏色`}>
          {TEAM_COLORS.map((t) => (
            <button
              key={t.c}
              role="radio"
              aria-checked={color === t.c}
              aria-label={t.label}
              className={color === t.c ? 'on' : ''}
              style={{ background: t.c }}
              onClick={() => {
                onPick(t.c)
                onOpen(false)
              }}
            />
          ))}
          <label className={'gc-set-custom' + (preset ? '' : ' on')} style={preset ? undefined : { background: color }} aria-label="自訂顏色">
            <input type="color" value={color} onChange={(e) => onPick(e.target.value.toLowerCase())} />
          </label>
        </div>
      )}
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
/** the most zoom offered (beyond what the camera does itself, it's cropping) */
const MAX_ZOOM = 10
/** how much wider a separate ultra-wide camera sees than the main one */
const WIDE_LENS = 0.5

/** The camera's controls, the same whichever camera: the page's own, or (in the app) the phone's. */
type Cam = Omit<ReturnType<typeof useCamera>, 'revive'> & {
  revive: () => void
  /** the app's camera: the recording's quality, and changing it */
  quality?: QualityState
  setQuality?: (q: Quality) => void
}
type CamHook = (
  videoRef: RefObject<HTMLVideoElement | null>, recordingRef: RefObject<boolean>, holdRef: RefObject<boolean>,
  stageRef: RefObject<HTMLDivElement | null>, ready: boolean,
) => Cam

function useCamera(videoRef: RefObject<HTMLVideoElement | null>, recordingRef: RefObject<boolean>, holdRef: RefObject<boolean>) {
  const { toast } = useUI()
  const [status, setStatus] = useState<'starting' | 'on' | 'error'>('starting')
  const [message, setMessage] = useState('')
  const [zoom, setZoomState] = useState(1)
  const [range, setRange] = useState({ min: 1, max: MAX_ZOOM })
  const stream = useRef<MediaStream | null>(null)
  const lens = useRef<{ main?: string; wide?: string; current?: string }>({})
  const hw = useRef<ZoomCaps | null>(null)
  /** the main camera's own zoom range, kept while the ultra-wide is open */
  const hwMain = useRef<ZoomCaps | null>(null)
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
      hwMain.current = hw.current
      const h = hw.current
      // a camera whose own zoom goes below 1 has its ultra-wide built in (some Android phones)
      const min = h && h.min < 1 ? Math.max(h.min, 0.5) : lens.current.wide ? 0.5 : 1
      // cropping alone goes to 5×; a camera that zooms itself, as far as it goes (up to 10×)
      setRange({ min, max: h ? Math.min(MAX_ZOOM, Math.max(h.max, 5)) : 5 })
      digital.current = 1
      want.current = 1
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

  /**
   * The picture back if the camera was cut off: in the iOS app, ending the recording's microphone, or a
   * screen of the phone's own over the page (the trimmer, the share menu), can end or mute the camera
   * too, leaving the picture black. Reopened from scratch (zoom back to 1), as when the page opened.
   */
  const revive = useCallback(() => {
    if (document.hidden || gen.current === 0) return
    const track = stream.current?.getVideoTracks()[0]
    if (!track || track.readyState === 'ended' || track.muted) return void start()
    const v = videoRef.current
    if (v?.paused) void v.play().catch(() => {})
  }, [start, videoRef])

  // back from the background: the browser may have ended the camera
  useEffect(() => {
    document.addEventListener('visibilitychange', revive)
    return () => document.removeEventListener('visibilitychange', revive)
  }, [revive])

  // the camera cut off while the page is on screen: a muted one often comes back by itself, so a moment's grace
  useEffect(() => {
    if (status !== 'on') return
    const track = stream.current?.getVideoTracks()[0]
    if (!track) return
    let timer: number | undefined
    const later = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => !holdRef.current && revive(), 800)
    }
    track.addEventListener('ended', later)
    track.addEventListener('mute', later)
    return () => {
      clearTimeout(timer)
      track.removeEventListener('ended', later)
      track.removeEventListener('mute', later)
    }
  }, [status, revive, holdRef])

  /*
   * Zoom is one number, as in the phone's camera app: 0.5 (ultra-wide) up to MAX_ZOOM. Where the
   * camera can zoom itself (track constraint `zoom`) it does; the rest is done by cropping (`digital`).
   * Below 1, on a phone whose ultra-wide is a separate camera, that camera is opened and cropped
   * (it sees twice as wide as the main one). Swapping cameras blanks the picture for a moment, so it
   * isn't done while recording: the zoom then stays within the lens in use.
   */
  const want = useRef(1)
  const busy = useRef(false)
  const warned = useRef(0)
  const onWide = () => !!lens.current.wide && lens.current.current === lens.current.wide
  const needsWide = (z: number) => z < 1 && !!lens.current.wide && !(hwMain.current && hwMain.current.min <= z)

  const applyZoom = async (z: number) => {
    const l = lens.current
    const wide = recordingRef.current ? onWide() : needsWide(z)
    if (wide && !onWide()) await open(l.wide)
    if (!wide && onWide()) await open(l.main)
    if (wide) {
      digital.current = Math.max(1, z / WIDE_LENS)
      return
    }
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

  /** Zoom to `z` (clamped). Fine to call on every pointer move: only the latest value is applied. */
  const zoomTo = (z: number) => {
    let lo = range.min
    let hi = range.max
    if (recordingRef.current && lens.current.wide) {
      // stay on the lens that is recording
      if (onWide()) hi = 1
      else lo = Math.max(1, hwMain.current?.min ?? 1)
      if ((z < lo - 0.01 || z > hi + 0.01) && Date.now() - warned.current > 3000) {
        warned.current = Date.now()
        toast('錄影中無法切換超廣角鏡頭')
      }
    }
    const next = Math.round(Math.min(hi, Math.max(lo, z)) * 100) / 100
    want.current = next
    setZoomState(next)
    if (busy.current) return
    busy.current = true
    void (async () => {
      try {
        for (;;) {
          const target = want.current
          await applyZoom(target)
          if (want.current === target) break
        }
      } catch (e) {
        console.warn('[賽事錄影] 倍率', e)
      } finally {
        busy.current = false
      }
    })()
  }

  return { status, message, zoom, range, presets: range.min < 1 ? [0.5, 1, 2] : [1, 2], digital, zoomTo, revive, retry: () => void start() }
}

/** whether the app's camera has the microphone (asked for as it opens) */
let camAudio = true
/** the app's recording's size: the scorebug is sent drawn at it */
const recSize = { w: FRAME.w, h: FRAME.h }

/**
 * The app's camera (GameCam.swift): it shows behind the page, at the stage's place, and zooms as the
 * phone's camera app does (its lenses switch by themselves). The same controls as `useCamera`.
 */
function useNativeCamera(
  _video: RefObject<HTMLVideoElement | null>, _recording: RefObject<boolean>, holdRef: RefObject<boolean>,
  stageRef: RefObject<HTMLDivElement | null>, ready: boolean,
): Cam {
  const [status, setStatus] = useState<'starting' | 'on' | 'error'>('starting')
  const [message, setMessage] = useState('')
  const [zoom, setZoomState] = useState(1)
  const [range, setRange] = useState({ min: 1, max: 5 })
  const [presets, setPresets] = useState([1, 2])
  const digital = useRef(1)
  const gen = useRef(0)
  const want = useRef(1)
  const busy = useRef(false)
  const { toast } = useUI()
  const [quality, setQualityState] = useState<QualityState | undefined>(undefined)
  const took = (q: QualityState) => {
    recSize.w = q.width
    recSize.h = q.height
    setQualityState(q)
  }

  const start = useCallback(async () => {
    const my = ++gen.current
    setStatus('starting')
    try {
      const r = await camPlugin.start({ keep: loadRec()?.path, ...loadQuality() })
      if (my !== gen.current) return
      camAudio = r.audio
      took(r)
      setRange({ min: r.min, max: r.max })
      setPresets(r.presets)
      want.current = 1
      setZoomState(1)
      setStatus('on')
    } catch (e) {
      console.warn('[賽事錄影] 相機', e)
      if (my !== gen.current) return
      const err = e as { code?: string; message?: string }
      setMessage(err.code === 'denied' ? '相機權限被拒絕。\n請到 iPhone「設定 › HOOPERALLY. › 相機」允許後，再試一次。' : err.message || '相機無法啟動。')
      setStatus('error')
    }
  }, [])

  // opened once the page has slid in (`ready`)
  useEffect(() => {
    if (!ready) return
    void start()
    return () => {
      gen.current++
      void camPlugin.stop()
    }
  }, [start, ready])

  // the picture goes where the stage is: as the page settles, turns or resizes
  useEffect(() => {
    if (status !== 'on') return
    const el = stageRef.current
    if (!el) return
    let raf = 0
    const send = () => {
      const r = el.getBoundingClientRect()
      void camPlugin.layout({ x: r.left, y: r.top, w: r.width, h: r.height, vw: window.innerWidth }).catch(() => {})
    }
    const soon = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(send)
    }
    send()
    const ro = new ResizeObserver(soon)
    ro.observe(el)
    window.addEventListener('resize', soon)
    // the page slides in: once it has come to rest
    const late = [120, 450, 900].map((ms) => window.setTimeout(send, ms))
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('resize', soon)
      late.forEach(clearTimeout)
    }
  }, [status, stageRef])

  // the microphone lost (another app has it): the camera goes on, the recording without sound
  useEffect(() => {
    const h = camPlugin.addListener('mic', (e) => {
      camAudio = e.on
      if (!e.on) toast('麥克風被其他 App 使用中，錄影將沒有聲音')
    })
    return () => void h.then((x) => x.remove())
  }, [toast])

  /** The camera back on after resting (not while the recording is reviewed). */
  const revive = useCallback(() => {
    if (document.hidden || gen.current === 0 || holdRef.current) return
    void camPlugin.resume().catch(() => {})
  }, [holdRef])
  useEffect(() => {
    document.addEventListener('visibilitychange', revive)
    return () => document.removeEventListener('visibilitychange', revive)
  }, [revive])

  /** Zoom to `z` (clamped). Fine to call on every pointer move: only the latest value is applied. */
  const zoomTo = (z: number) => {
    const next = Math.round(Math.min(range.max, Math.max(range.min, z)) * 100) / 100
    want.current = next
    setZoomState(next)
    if (busy.current) return
    busy.current = true
    void (async () => {
      try {
        for (;;) {
          const target = want.current
          await camPlugin.zoom({ z: target })
          if (want.current === target) break
        }
      } catch (e) {
        console.warn('[賽事錄影] 倍率', e)
      } finally {
        busy.current = false
      }
    })()
  }

  /** HD / 4K, 30 / 60 fps (what the phone can't do: the nearest it can, as the button then shows) */
  const setQuality = (q: Quality) => {
    void camPlugin.setQuality(q).then((got) => {
      took(got)
      saveQuality(got)
    }, () => toast('無法切換畫質'))
  }

  return { status, message, zoom, range, presets, digital, zoomTo, revive, retry: () => void start(), quality, setQuality }
}

const useCam: CamHook = hasGameCam ? useNativeCamera : useCamera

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
  // 精華: moments marked while recording (seconds in), and when the recording started (performance.now())
  const marks = useRef<number[]>([])
  const [markCount, setMarkCount] = useState(0)
  const t0 = useRef(0)

  const makeClip = (parts: Blob[], type: string, startedAt: number, recovered: boolean, marked: number[]): Clip | null => {
    const blob = new Blob(parts, { type })
    if (!blob.size) return null
    const ext = type.includes('mp4') ? 'mp4' : 'webm'
    const d = new Date(startedAt)
    const p = (n: number) => String(n).padStart(2, '0')
    const name = `hooperally-game-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${ext}`
    return { blob, url: URL.createObjectURL(blob), type, ext, name, saved: false, recovered, marks: marked }
  }

  // a recording the last visit never saved (the tab was closed or crashed): offer it back
  useEffect(() => {
    let dead = false
    readClip()
      .then((c) => {
        if (dead || !c || recorder.current) return
        const found = makeClip(c.parts, c.type, c.startedAt, true, c.marks)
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
      const done = makeClip([...(stored?.parts ?? []), ...inMemory], type2, startedAt, false, [...marks.current])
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
    marks.current = []
    setMarkCount(0)
    setPhase('recording')
    navigator.vibrate?.(30)
    t0.current = performance.now()
    const step = () => {
      setSeconds(Math.floor((performance.now() - t0.current) / 1000))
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

  /** 精華: mark this moment; the count so far, or 0 when not recording */
  const mark = (): number => {
    if (!recorder.current) return 0
    const at = Math.round(((performance.now() - t0.current) / 1000) * 10) / 10
    // two taps in a row are the same moment
    const last = marks.current[marks.current.length - 1]
    if (last !== undefined && at - last < 2) return marks.current.length
    marks.current.push(at)
    setMarkCount(marks.current.length)
    void saveMarks(marks.current).catch(() => {})
    return marks.current.length
  }

  const markSaved = () => setClip((c) => (c ? { ...c, saved: true } : c))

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

  return { phase, seconds, clip, markCount, mark, markSaved, start: () => void start(), stop, save, discard: () => void discard(), close }
}

/**
 * Recording with the app's camera (GameCam.swift): the app writes the file itself, the scorebug laid
 * over it, so stopping is instant. The same controls as `useRecorder`. A recording cut short (the app
 * closed) stays in the app, and is offered back on the next visit.
 */
function useNativeRecorder(): ReturnType<typeof useRecorder> {
  const { toast, confirm } = useUI()
  const [phase, setPhase] = useState<Phase>('idle')
  const [seconds, setSeconds] = useState(0)
  const [clip, setClip] = useState<Clip | null>(null)
  const live = useRef(false)
  const current = useRef<RecState | null>(null)
  // the screen kept the way it was held while recording (turning it mid-game would change the picture)
  const locked = useRef(false)
  const lockTurn = async () => {
    try {
      const { type } = await ScreenOrientation.orientation()
      await ScreenOrientation.lock({ orientation: type })
      locked.current = true
    } catch {
      // not where it can be locked: it turns as before
    }
  }
  const unlockTurn = () => {
    if (!locked.current) return
    locked.current = false
    void ScreenOrientation.unlock().catch(() => {})
  }
  useEffect(() => () => unlockTurn(), [])
  const tick = useRef<number | undefined>(undefined)
  const marks = useRef<number[]>([])
  const [markCount, setMarkCount] = useState(0)
  const t0 = useRef(0)

  const makeClip = (file: NativeClip, startedAt: number, recovered: boolean, marked: number[]): Clip => {
    const d = new Date(startedAt)
    const p = (n: number) => String(n).padStart(2, '0')
    const name = `hooperally-game-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.mov`
    return { blob: new Blob(), url: '', type: 'video/quicktime', ext: 'mov', name, saved: false, recovered, marks: marked, file }
  }

  // a recording the last visit never saved (the app was closed, or left mid-game): offer it back
  useEffect(() => {
    const r = loadRec()
    if (!r) return
    let dead = false
    camPlugin.probe({ path: r.path }).then(
      ({ duration }) => {
        if (dead || live.current) return
        setClip(makeClip({ path: r.path, duration }, r.startedAt, true, r.marks))
        setPhase('review')
      },
      () => !dead && dropRec(),
    )
    return () => {
      dead = true
    }
  }, [])

  const stop = useCallback(() => {
    if (!live.current) return
    live.current = false
    clearTimeout(tick.current)
    unlockTurn()
    setPhase('saving')
    const rec = current.current
    camPlugin.finish().then(
      (file) => {
        setClip(makeClip(file, rec?.startedAt ?? Date.now(), false, [...marks.current]))
        setPhase('review')
      },
      (e: unknown) => {
        dropRec()
        setPhase('idle')
        toast((e as Error)?.message || '錄影失敗，請再試一次')
      },
    )
  }, [toast])

  // the app sent to the background: the camera stops, so the recording does too
  useEffect(() => {
    const hidden = () => document.hidden && stop()
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [stop])
  // (leaving the page: the camera's closing finishes the file, offered back next time)
  useEffect(() => () => clearTimeout(tick.current), [])

  const start = async () => {
    if (phase !== 'idle') return
    setPhase('arming')
    if (!camAudio) {
      const go = await confirm({ title: '無法使用麥克風', message: '請到 iPhone「設定 › HOOPERALLY. › 麥克風」允許。要錄沒有聲音的影片嗎？', confirmText: '只錄畫面' })
      if (!go) return setPhase('idle')
    }
    // the camera giving pictures first (started over if something cut it off)
    const { ok } = await camPlugin.resume().catch(() => ({ ok: false }))
    if (!ok) {
      setPhase('idle')
      toast('相機沒有畫面，請返回後重新開啟賽事錄影')
      return
    }
    await lockTurn()
    try {
      const { path } = await camPlugin.record()
      current.current = { path, startedAt: Date.now(), marks: [] }
      saveRec(current.current)
    } catch (e) {
      unlockTurn()
      setPhase('idle')
      toast((e as Error)?.message || '無法開始錄影')
      return
    }
    live.current = true
    marks.current = []
    setMarkCount(0)
    setSeconds(0)
    setPhase('recording')
    navigator.vibrate?.(30)
    t0.current = performance.now()
    const step = () => {
      setSeconds(Math.floor((performance.now() - t0.current) / 1000))
      tick.current = window.setTimeout(step, 250)
    }
    step()
  }

  const close = () => {
    if (clip?.file) void camPlugin.remove({ path: clip.file.path }).catch(() => {})
    setClip(null)
    setPhase('idle')
    dropRec()
  }
  const discard = async () => {
    if (clip && !clip.saved && !(await confirm({ title: '刪除這段錄影？', message: '刪除後影片無法復原。', confirmText: '刪除', danger: true }))) return
    close()
  }

  /** 精華: mark this moment; the count so far, or 0 when not recording */
  const mark = (): number => {
    if (!live.current) return 0
    const at = Math.round(((performance.now() - t0.current) / 1000) * 10) / 10
    const last = marks.current[marks.current.length - 1]
    if (last !== undefined && at - last < 2) return marks.current.length
    marks.current.push(at)
    setMarkCount(marks.current.length)
    if (current.current) saveRec({ ...current.current, marks: [...marks.current] })
    return marks.current.length
  }

  const markSaved = () => setClip((c) => (c ? { ...c, saved: true } : c))

  return { phase, seconds, clip, markCount, mark, markSaved, start: () => void start(), stop, save: () => {}, discard: () => void discard(), close }
}

const useRec: (canvasRef: RefObject<HTMLCanvasElement | null>) => ReturnType<typeof useRecorder> = hasGameCam ? () => useNativeRecorder() : useRecorder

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

/* ---------- page bits ---------- */

/**
 * This page is made for lying sideways: the phone's own width, not the zoomed-out desktop layout
 * other pages get when the phone turns (that layout pushed this page off the screen's edge).
 */
export function useNativeViewport() {
  useLayoutEffect(() => {
    const root = document.documentElement
    const fit = (window as Window & { __fitViewport?: () => void }).__fitViewport
    root.classList.add('vp-native')
    fit?.()
    return () => {
      root.classList.remove('vp-native')
      fit?.()
    }
  }, [])
}

/** A black page: the browser's bars and the overscroll match the camera. */
export function useDarkChrome(seeThrough = false) {
  useLayoutEffect(() => {
    const root = document.documentElement
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    const prev = { root: root.style.background, body: document.body.style.background, theme: meta?.content }
    // see-through: the app's camera shows from behind the page (the app keeps black round it)
    root.style.background = seeThrough ? 'transparent' : '#000'
    document.body.style.background = seeThrough ? 'transparent' : '#000'
    if (meta) meta.content = '#000000'
    return () => {
      root.style.background = prev.root
      document.body.style.background = prev.body
      if (meta && prev.theme) meta.content = prev.theme
    }
  }, [seeThrough])
}

export function useMedia(query: string): boolean {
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

