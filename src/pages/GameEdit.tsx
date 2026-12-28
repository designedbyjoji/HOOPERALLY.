import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useUI } from '../components/ui'
import { IconBack } from '../components/Icons'
import { BugHits, BugSettings, ScorePad, useDarkChrome, useMedia, useNativeViewport } from './GameCam'
import { ClipReview } from './GameCamReview'
import type { Clip } from './GameCamReview'
import { PANEL_PAD, asPanel, bugBox, bugSize, fontsChanged, overlayKey, paintOverlay, paintPanel, setScoreMotion } from '../lib/scorebug'
import type { Bug, Side } from '../lib/scorebug'
import { burnClip, clipSrc } from '../lib/gameClip'
import { releaseVideo } from '../lib/media'
import type { NativeClip } from '../lib/gameClip'
import {
  RANGE_MAX, RANGE_MIN, bugAt, bugFrames, brandPicture, cleanBug, loadBrand, loadProject, rangeAround, saveProject, scoreDots,
} from '../lib/gameEdit'
import type { EditProject, Range, TapKind } from '../lib/gameEdit'

/**
 * 賽事錄影's 匯入: a game video from the library, watched again to pick its 精華 and, if wanted, to
 * score it after the fact. The picture stays still at the top; under it a timeline that slides under
 * a fixed line (the moment shown), with each 精華 on it as a band whose ends can be dragged. The
 * scorebug, when on, is scored just as when recording (the same buttons), each tap kept at its moment.
 * 完成 opens the same review as a recording, where each 精華 is cut (with the scorebug over it).
 */
export function GameEdit() {
  const [project] = useState(loadProject)
  if (!project) return <Navigate to="/gamecam" replace />
  return <Editor first={project} />
}

/** the timeline's scale: pixels per second of video */
const PX = 12
/** how long a team's −N button stays after points are added */
const UNDO_MS = 4000

const mmss = (t: number) => {
  const s = Math.max(0, Math.floor(t))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const p = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`
}

function Editor({ first }: { first: EditProject }) {
  useDarkChrome()
  useNativeViewport()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const portrait = useMedia('(orientation: portrait)')
  const [p, setP] = useState(first)
  const pRef = useRef(p)
  useLayoutEffect(() => {
    pRef.current = p
  })
  useEffect(() => saveProject(p), [p])
  const { width: W, height: H, duration } = p.video

  const videoRef = useRef<HTMLVideoElement>(null)
  const overRef = useRef<HTMLCanvasElement>(null)
  const panelRef = useRef<HTMLCanvasElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  // the moment shown, exactly (the state below follows it a second at a time)
  const tRef = useRef(0)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [broken, setBroken] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const [settings, setSettings] = useState(false)
  const [review, setReview] = useState(false)
  const bugBtn = useRef<HTMLButtonElement>(null)
  const closeSettings = useCallback(() => setSettings(false), [])

  const cur = useMemo(() => bugAt(p, time).b, [p, time])
  // where the page itself last put the timeline: a scroll to there isn't a finger's
  const autoLeft = useRef(-1)

  /* ---------- the picture: the video, with the scorebug and the brand mark over it ---------- */

  // the last scorebug tap: stopped, its roll or three plays out in real time from when it was made
  // (on the video's clock it would wait at its first frame until the video moves on)
  const lastTap = useRef<{ t: number; at: number } | null>(null)

  useEffect(() => {
    const over = overRef.current
    const ctx = over?.getContext('2d')
    if (!over || !ctx) return
    // the overlay is only a preview (the 精華 get it at the video's own size): drawn as big as it shows
    // on the screen (2× at most), not at the video's size, a fraction of the pixels to paint
    const shown = over.clientWidth * Math.min(2, window.devicePixelRatio || 1)
    const scale = Math.min(1, Math.max(480, shown || 1280) / W)
    const ow = Math.round(W * scale)
    const oh = Math.round(H * scale)
    over.width = ow
    over.height = oh
    let raf = 0
    let last = 0
    let painted = ''
    let brand: Awaited<ReturnType<typeof loadBrand>> | null = null
    void loadBrand().then((b) => (brand = b))
    void document.fonts?.load('20px "Dela Gothic One"')
    const frame = (now = performance.now()) => {
      raf = requestAnimationFrame(frame)
      if (now - last < 1000 / 30 - 4) return
      last = now
      const v = videoRef.current
      // playing, the video says where it is; stopped, the timeline does (a seek still under way
      // would otherwise pull it back to where the video was)
      const t = v && !v.paused ? v.currentTime : tRef.current
      tRef.current = t
      // the timeline follows the video while it plays
      const strip = stripRef.current
      if (v && !v.paused && strip) {
        const x = t * PX
        autoLeft.current = x
        strip.scrollLeft = x
      }
      // the state behind the page's buttons, a tenth of a second at a time
      // (once a second: the page's buttons and clock only need that, and each update redraws the page)
      setTime((s) => (Math.floor(s) !== Math.floor(t) ? t : s))
      const proj = pRef.current
      if (!proj.bugOn) {
        if (painted !== 'off') {
          ctx.clearRect(0, 0, ow, oh)
          painted = 'off'
        }
        return
      }
      const { b, motion } = bugAt(proj, t)
      const ms = t * 1000
      if (v && !v.paused) setScoreMotion(motion)
      else {
        // stopped: a score just tapped here plays out from when the finger made it; any other is done
        const last = lastTap.current
        const since = last && Math.abs(last.t - t) < 0.001 ? performance.now() - last.at : 1e7
        const settled: typeof motion = {}
        for (const side of ['away', 'home'] as const) {
          const m = motion[side]
          if (m) settled[side] = { ...m, at: Math.abs(m.at - ms) < 1 ? ms - since : ms - 1e7 }
        }
        setScoreMotion(settled)
      }
      const key = [overlayKey(b, ms), !!brand?.wordmark.complete].join('|')
      if (key !== painted) {
        painted = key
        paintOverlay(ctx, brand, b, ms, ow, oh)
      }
      const pc = panelRef.current
      if (pc && pc.clientWidth) {
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const w = Math.round(pc.clientWidth * dpr)
        const h = Math.round(pc.clientHeight * dpr)
        if (pc.width !== w || pc.height !== h) {
          pc.width = w
          pc.height = h
        }
        paintPanel(pc, asPanel(b), ms)
      }
    }
    frame()
    return () => {
      cancelAnimationFrame(raf)
      setScoreMotion(null)
    }
  }, [W, H])

  // the names' characters, for the canvas (it doesn't make the browser fetch fonts by itself)
  const names = p.bug.game + p.bug.away + p.bug.home
  useEffect(() => {
    document.fonts?.load('20px "Dela Gothic One"', names.toUpperCase() || 'A').then(fontsChanged, () => {})
  }, [names])

  /* ---------- playing and moving through it ---------- */

  const settle = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(settle.current), [])
  // the video let go of when the editor closes (after its slide away)
  useEffect(() => {
    const v = videoRef.current
    return () => releaseVideo(v, 600)
  }, [])

  // One seek at a time: while the video is still getting to one, only the latest place asked for
  // waits (seeks piled up on a big video, and it lagged far behind the finger).
  const pendingSeek = useRef<{ to: number; rough: boolean } | null>(null)
  const go = (v: HTMLVideoElement, to: number, rough: boolean) => {
    if (rough && 'fastSeek' in v) v.fastSeek(to)
    else v.currentTime = to
  }
  const onSeeked = () => {
    const p = pendingSeek.current
    const v = videoRef.current
    pendingSeek.current = null
    if (p && v) go(v, p.to, p.rough)
  }
  const seek = (t: number, rough = false) => {
    const v = videoRef.current
    const to = Math.min(duration, Math.max(0, t))
    tRef.current = to
    if (!v) return
    if (v.seeking) pendingSeek.current = { to, rough }
    else go(v, to, rough)
  }
  /** jump to `t`, the timeline with it */
  const jump = (t: number) => {
    seek(t)
    const strip = stripRef.current
    if (strip) {
      autoLeft.current = t * PX
      strip.scrollLeft = t * PX
    }
    setTime(t)
  }

  const toggle = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) {
      // from the moment shown on the timeline, wherever the video itself got to
      pendingSeek.current = null
      let from = tRef.current
      if (from >= duration - 0.05) from = 0
      if (Math.abs(v.currentTime - from) > 0.05) v.currentTime = from
      tRef.current = from
      void v.play().catch(() => toast('無法播放這段影片'))
    } else v.pause()
  }

  // the timeline moved by a finger (or its glide after): the picture goes there
  const onStripScroll = () => {
    const strip = stripRef.current
    if (!strip) return
    const x = strip.scrollLeft
    if (Math.abs(x - autoLeft.current) < 1) return
    autoLeft.current = -1
    const t = x / PX
    seek(t, true)
    setTime(t)
    clearTimeout(settle.current)
    // when it stops: exactly there
    settle.current = window.setTimeout(() => seek(strip.scrollLeft / PX), 140)
  }
  const grabStrip = () => videoRef.current?.pause()

  /* ---------- 精華 ---------- */

  const sorted = (hs: Range[]) => [...hs].sort((a, b) => a.start - b.start)
  const markHighlight = () => {
    const t = tRef.current
    const inside = p.highlights.findIndex((r) => t >= r.start && t <= r.end)
    if (inside >= 0) {
      setSelected(inside)
      return toast(`此處已標記為精華 ${inside + 1}`)
    }
    const r = rangeAround(t, duration)
    const list = sorted([...p.highlights, r])
    setP((s) => ({ ...s, highlights: list }))
    setSelected(list.indexOf(r))
    navigator.vibrate?.(20)
  }
  const setRange = (i: number, r: Range) => setP((s) => ({ ...s, highlights: s.highlights.map((h, j) => (j === i ? r : h)) }))
  const removeHighlight = (i: number) => {
    setP((s) => ({ ...s, highlights: s.highlights.filter((_, j) => j !== i) }))
    setSelected(null)
  }
  const playHighlight = (i: number) => {
    const at = p.highlights[i].start
    jump(at)
    const v = videoRef.current
    if (!v) return
    // straight there, past any seek still waiting
    pendingSeek.current = null
    v.currentTime = at
    void v.play().catch(() => {})
  }
  // a band's end dragged past the other band's: kept in order once let go
  const tidy = () => setP((s) => ({ ...s, highlights: sorted(s.highlights) }))

  /* ---------- the scorebug, scored at the moment shown ---------- */

  const nextId = useRef(Math.max(0, ...p.taps.map((t) => t.id)) + 1)
  const tap = (k: TapKind) => {
    lastTap.current = { t: tRef.current, at: performance.now() }
    const id = nextId.current++
    setP((s) => ({ ...s, taps: [...s.taps, { ...k, id, t: tRef.current } as EditProject['taps'][number]] }))
    return id
  }
  const now = () => bugAt(pRef.current, tRef.current).b
  const name = (side: Side) => p.bug[side].trim() || (side === 'away' ? 'AWAY' : 'HOME')

  // each team's points just added (the −N button takes them back, one by one)
  const [undo, setUndo] = useState<Record<Side, { id: number; d: number }[]>>({ away: [], home: [] })
  const undoTimers = useRef<Record<Side, number | undefined>>({ away: undefined, home: undefined })
  useEffect(() => () => Object.values(undoTimers.current).forEach((t) => clearTimeout(t)), [])
  const keepUndo = (side: Side) => {
    clearTimeout(undoTimers.current[side])
    undoTimers.current[side] = window.setTimeout(() => setUndo((u) => ({ ...u, [side]: [] })), UNDO_MS)
  }
  const score = (side: Side, d: number) => {
    const id = tap({ k: 'score', side, d })
    navigator.vibrate?.(d === 3 ? [20, 40, 20, 40, 20] : d === 2 ? [20, 40, 20] : d > 0 ? 15 : [30, 40, 30])
    if (d > 0) {
      setUndo((u) => ({ ...u, [side]: [...u[side], { id, d }] }))
      keepUndo(side)
    }
  }
  const undoScore = (side: Side) => {
    const last = undo[side].at(-1)
    if (!last) return
    setP((s) => ({ ...s, taps: s.taps.filter((t) => t.id !== last.id) }))
    setUndo((u) => ({ ...u, [side]: u[side].slice(0, -1) }))
    navigator.vibrate?.([30, 40, 30])
    keepUndo(side)
  }
  const tapClock = () => {
    const b = now()
    if (b.endAt === null && b.left <= 0) return toast('這一節結束了，點節次換下一節')
    tap({ k: 'clock' })
    navigator.vibrate?.(15)
  }
  const tapPeriod = () => {
    const b = now()
    if (b.endAt !== null) return toast('先暫停計時，再換下一節')
    tap({ k: 'period', to: (b.period + 1) % (b.periods + 1) })
  }
  const timeout = (side: Side, d: 1 | -1) => {
    const b = now()
    const used = b.used[side] + d
    if (used > b.timeouts) return toast(b.timeouts ? `${name(side)} 的暫停已經用完` : '沒有設定暫停次數')
    if (used < 0) return
    tap({ k: 'timeout', side, d })
    navigator.vibrate?.(d === 1 ? 15 : [30, 40, 30])
    toast(d === 1 ? `${name(side)} 暫停，剩 ${b.timeouts - used} 次` : `${name(side)} 退回一次暫停`)
  }
  // the settings card changes the names, the look and the format; picking a period is a tap at this moment
  const setBug = (f: (b: Bug) => Bug) => {
    const b = now()
    const next = f(b)
    if (next.period !== b.period) tap({ k: 'period', to: next.period })
    setP((s) => ({ ...s, bug: cleanBug({ ...s.bug, style: next.style, game: next.game, away: next.away, home: next.home, timeouts: next.timeouts, periods: next.periods, minutes: next.minutes, shot: next.shot, show: next.show, colors: next.colors }) }))
  }
  const resetScore = async () => {
    if (await confirm({ title: '清除這段影片的計分紀錄？', message: '比分、計時、節次與暫停紀錄將一併清除，隊名與賽制會保留。', confirmText: '清除', danger: true })) {
      setP((s) => ({ ...s, taps: [] }))
      setUndo({ away: [], home: [] })
    }
  }
  // AWAY and HOME trade places: the names and colours, and every tap of one team's becomes the other's,
  // so the scores and timeouts trade at every moment of the video
  const swapTeams = () => {
    const flip = (s: Side): Side => (s === 'away' ? 'home' : 'away')
    setP((s) => ({
      ...s,
      bug: { ...s.bug, away: s.bug.home, home: s.bug.away, colors: { away: s.bug.colors.home, home: s.bug.colors.away } },
      taps: s.taps.map((t) => ('side' in t ? { ...t, side: flip(t.side) } : t)),
    }))
    setUndo((u) => ({ away: u.home, home: u.away }))
  }
  const bugOn = () => {
    setP((s) => ({ ...s, bugOn: true }))
    setSettings(true)
  }
  const bugOff = () => {
    setP((s) => ({ ...s, bugOn: false }))
    setSettings(false)
    toast('已移除 SCOREBUG，計分紀錄會保留')
  }

  /* ---------- 完成: the review, where the 精華 are cut ---------- */

  const openReview = () => {
    videoRef.current?.pause()
    setSelected(null)
    setReview(true)
  }
  const reviewClip = useMemo<Clip>(
    () => ({ blob: new Blob(), url: '', type: 'video/mp4', ext: 'mp4', name: '', saved: false, recovered: false, marks: [], native: p.video, ranges: p.highlights }),
    [p.video, p.highlights],
  )
  // the review's preview gets the scorebug too, painted for the moment it's at
  const reviewBrand = useRef<Awaited<ReturnType<typeof loadBrand>> | null>(null)
  useEffect(() => {
    void loadBrand().then((b) => (reviewBrand.current = b))
  }, [])
  const paintOver = useMemo(() => {
    let painted = ''
    return (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => {
      const brand = reviewBrand.current
      const { b, motion } = bugAt(pRef.current, t)
      setScoreMotion(motion)
      const ms = t * 1000
      const key = [overlayKey(b, ms), !!brand, w, h].join('|')
      if (key === painted) return
      painted = key
      paintOverlay(ctx, brand, b, ms, w, h)
    }
  }, [])
  const burn = async (src: NativeClip, r: Range, onProgress?: (done: number) => void) => {
    const proj = pRef.current
    const frames = await bugFrames(proj, r)
    const brand = brandPicture(await loadBrand(), proj.video.width, proj.video.height)
    return burnClip(src, r.start, r.end, frames, brand, onProgress)
  }

  const back = () => {
    if (history.length > 1) nav(-1)
    else nav('/gamecam')
  }

  const box = bugBox(cur, W, H)
  const panelB = asPanel(cur)
  const size = bugSize(panelB)
  const hitProps = {
    b: cur,
    running: cur.endAt !== null,
    name,
    onScore: score,
    onClock: tapClock,
    onClockHold: () => tap({ k: 'clockReset' }),
    onPeriod: tapPeriod,
    onShot: () => {
      tap({ k: 'shot' })
      navigator.vibrate?.(15)
    },
    onTimeout: timeout,
    onSettings: () => setSettings(true),
  }
  const sel = selected !== null ? p.highlights[selected] : null

  return (
    <div className={'gc-page ge' + (portrait ? ' tall' : ' wide') + (p.bugOn ? ' scored' : '')} style={{ ['--ar' as string]: `${W} / ${H}`, ['--arn' as string]: W / H, ['--away' as string]: p.bug.colors.away, ['--home' as string]: p.bug.colors.home }}>
      <header className="ge-top">
        <button className="gc-back" onClick={back} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <div className="ge-clock" aria-live="off">
          <b>{mmss(time)}</b> / {mmss(duration)}
        </div>
        <button className="glass-chip ge-done" onClick={openReview}>完成</button>
      </header>

      <div className="ge-view">
        <div className="ge-stage">
          <video
            ref={videoRef}
            className="ge-video"
            src={clipSrc(p.video)}
            playsInline
            preload="auto"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => setBroken(true)}
            onSeeked={onSeeked}
            onClick={toggle}
          />
          <canvas ref={overRef} className="ge-over" aria-hidden />
          {p.bugOn && (
            <div className="gc-hits" style={{ left: `${(box.x / W) * 100}%`, top: `${(box.y / H) * 100}%`, width: `${(box.w / W) * 100}%`, height: `${(box.h / H) * 100}%` }}>
              <BugHits {...hitProps} />
            </div>
          )}
          {p.bugOn && !portrait && (
            <ScorePad
              side={cur.style === 'stack'}
              name={name}
              onScore={score}
              undo={{ away: undo.away.map((u) => u.d), home: undo.home.map((u) => u.d) }}
              onUndo={undoScore}
              style={
                cur.style === 'stack'
                  ? { right: `${(1 - box.x / W) * 100}%`, top: `${((box.y + box.h / 2) / H) * 100}%`, translate: '0 -50%' }
                  : { left: `${((box.x + box.w / 2) / W) * 100}%`, width: `${(box.w / W) * 100}%`, bottom: `${(1 - box.y / H) * 100}%`, translate: '-50% 0' }
              }
            />
          )}
          {!playing && !broken && (
            <button className="ge-play-big" onClick={toggle} aria-label="播放">
              <svg width={26} height={30} viewBox="0 0 14 16" aria-hidden><path d="M1 1.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 1 1.5Z" fill="currentColor" /></svg>
            </button>
          )}
          {broken && (
            <div className="gc-msg" role="alert">
              <p>找不到這段影片（可能已被系統清除），請回到賽事錄影重新匯入。</p>
            </div>
          )}
        </div>

        {p.bugOn && portrait && (
          <>
            <ScorePad name={name} onScore={score} undo={{ away: undo.away.map((u) => u.d), home: undo.home.map((u) => u.d) }} onUndo={undoScore} tall />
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
          </>
        )}
      </div>

      <div className="ge-tools">
        {/* (play and pause: on the picture itself) the 精華 picked on the timeline */}
        <div className={'ge-sel' + (sel ? ' on' : '')} inert={!sel}>
          {sel && selected !== null && (
            <>
              <b>精華 {selected + 1}</b>
              <span>{mmss(sel.start)}–{mmss(sel.end)}・{Math.round(sel.end - sel.start)} 秒</span>
              <button className="glass-chip" onClick={() => playHighlight(selected)}>播放</button>
              <button className="glass-chip ge-del" onClick={() => removeHighlight(selected)}>刪除</button>
            </>
          )}
        </div>

        <Timeline
          stripRef={stripRef}
          duration={duration}
          highlights={p.highlights}
          dots={p.bugOn ? scoreDots(p.taps) : []}
          selected={selected}
          onScroll={onStripScroll}
          onGrab={grabStrip}
          onSelect={setSelected}
          onRange={(i, r, edge) => {
            setRange(i, r)
            seek(edge === 'start' ? r.start : r.end, true)
            setTime(edge === 'start' ? r.start : r.end)
          }}
          onRangeDone={tidy}
        />

        <div className="ge-controls">
          <button ref={bugBtn} className={'gc-bug-btn ge-bug' + (p.bugOn ? '' : ' off')} onClick={p.bugOn ? () => setSettings(true) : bugOn}>
            {p.bugOn ? <IconBack width={18} height={18} /> : <span className="ge-plus" aria-hidden>＋</span>}
            <span>SCOREBUG</span>
          </button>
          <button type="button" className="gc-mark ge-mark" onClick={markHighlight} aria-label={`標記精華${p.highlights.length ? `（已標記 ${p.highlights.length} 個）` : ''}`}>
            <span>精華</span>
            {p.highlights.length > 0 && <b>{p.highlights.length}</b>}
          </button>
        </div>
      </div>

      <BugSettings
        open={settings}
        b={cur}
        setB={setBug}
        origin={bugBtn}
        onClose={closeSettings}
        onReset={() => void resetScore()}
        onSwap={swapTeams}
        onRemove={bugOff}
      />

      {review && (
        <ClipReview
          clip={reviewClip}
          names={{ game: p.bug.game, away: p.bug.away, home: p.bug.home }}
          onSave={() => {}}
          onSaved={() => {}}
          onClose={() => setReview(false)}
          onDiscard={() => setReview(false)}
          cutPart={p.bugOn ? burn : undefined}
          paintOver={p.bugOn ? paintOver : undefined}
          size={p.video}
        />
      )}
    </div>
  )
}

/**
 * The timeline: it slides under a fixed line in the middle (the moment shown) — swipe it to move
 * through the video, it glides on like any list. Seconds ticked along it, the scores as dots in
 * their team's colour, each 精華 a band; a picked band has handles at both ends to drag.
 */
function Timeline({ stripRef, duration, highlights, dots, selected, onScroll, onGrab, onSelect, onRange, onRangeDone }: {
  stripRef: RefObject<HTMLDivElement | null>
  duration: number
  highlights: Range[]
  dots: { t: number; side: Side; d: number; id: number }[]
  selected: number | null
  onScroll: () => void
  onGrab: () => void
  onSelect: (i: number | null) => void
  onRange: (i: number, r: Range, edge: 'start' | 'end') => void
  onRangeDone: () => void
}) {
  // half the strip on each side, so the start and the end can reach the middle line
  const [half, setHalf] = useState(0)
  useLayoutEffect(() => {
    const el = stripRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setHalf(el.clientWidth / 2))
    ro.observe(el)
    return () => ro.disconnect()
  }, [stripRef])

  const labels = useMemo(() => {
    const every = duration > 1800 ? 60 : 30
    const out: number[] = []
    for (let t = 0; t <= duration; t += every) out.push(t)
    return out
  }, [duration])

  const drag = useRef<{ i: number; edge: 'start' | 'end'; x: number; r: Range } | null>(null)
  const grab = (e: ReactPointerEvent, i: number, edge: 'start' | 'end') => {
    e.stopPropagation()
    onGrab()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { i, edge, x: e.clientX, r: highlights[i] }
  }
  const move = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    const dt = (e.clientX - d.x) / PX
    const { start, end } = d.r
    const r = d.edge === 'start'
      ? { start: Math.min(end - RANGE_MIN, Math.max(0, end - RANGE_MAX, start + dt)), end }
      : { start, end: Math.max(start + RANGE_MIN, Math.min(duration, start + RANGE_MAX, end + dt)) }
    onRange(d.i, r, d.edge)
  }
  const drop = () => {
    if (!drag.current) return
    drag.current = null
    onRangeDone()
  }

  return (
    <div className="ge-time">
      <div className="ge-strip" ref={stripRef} onScroll={onScroll} onTouchStart={onGrab} onPointerDown={onGrab} onClick={() => onSelect(null)}>
        <div className="ge-track" style={{ width: duration * PX + half * 2, ['--half' as string]: `${half}px` }}>
          <div className="ge-ticks" style={{ left: half, width: duration * PX }} />
          {labels.map((t) => (
            <span key={t} className="ge-label" style={{ left: half + t * PX }}>{mmss(t)}</span>
          ))}
          {dots.map((d) => (
            <i key={d.id} className={'ge-dot ' + d.side + (d.d === 3 ? ' three' : '')} style={{ left: half + d.t * PX }} />
          ))}
          {highlights.map((r, i) => (
            <div
              key={i}
              className={'ge-band' + (selected === i ? ' on' : '')}
              style={{ left: half + r.start * PX, width: (r.end - r.start) * PX }}
              onClick={(e) => {
                e.stopPropagation()
                onSelect(selected === i ? null : i)
              }}
            >
              <span>{i + 1}</span>
              {selected === i && (
                <>
                  <i className="ge-grip start" onPointerDown={(e) => grab(e, i, 'start')} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop} onClick={(e) => e.stopPropagation()} aria-label="拖動精華開頭" />
                  <i className="ge-grip end" onPointerDown={(e) => grab(e, i, 'end')} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop} onClick={(e) => e.stopPropagation()} aria-label="拖動精華結尾" />
                </>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="ge-head" aria-hidden />
    </div>
  )
}
