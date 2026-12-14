import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLightChrome, useUI } from '../components/ui'
import { IconBack } from '../components/Icons'
import { DrawPad, LinesLayer, PenPill } from '../components/TacticLines'
import type { TacticLine, Tool } from '../lib/tactics'
import { RecordButton, RecordLayers, useTacticRecording } from '../components/TacticRecorder'

/**
 * 戰術版 (CLIPBOARD): a full court and two teams of five. Each team's pieces start in a pill at the side
 * (the pill folds away); drag a piece onto the court and anywhere on it, or back into its pill.
 * The 畫筆 between the pills draws the five play-diagram strokes over the court.
 * Positions are fractions of the court, kept in localStorage. They are stored for the upright court
 * (phones); on wide screens the court lies on its side and they are turned with it.
 * 錄影 (the dot on the 畫筆 pill) records the board with the microphone, to save or share as a video.
 */

const WIDE = '(min-width: 1024px)'
function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(WIDE)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => matchMedia(WIDE).matches,
  )
}
/** upright-court fraction → where it sits on screen (T1's basket on the left when lying down) */
const toScreen = (p: { x: number; y: number }, wide: boolean) => (wide ? { x: p.y, y: 1 - p.x } : p)
const fromScreen = (x: number, y: number, wide: boolean) => (wide ? { x: 1 - y, y: x } : { x, y })

type Team = 't1' | 't2'
type Pos = { x: number; y: number } | null
type Board = Record<Team, Pos[]>

const KEY = 'hooperally.clipboard'
const EMPTY: Board = { t1: [null, null, null, null, null], t2: [null, null, null, null, null] }
const NUMS = [1, 2, 3, 4, 5]

interface Saved {
  board: Board
  open: Record<Team, boolean>
  lines: TacticLine[]
}

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    if (s?.board?.t1?.length === 5 && s.board.t2?.length === 5) {
      return { board: s.board, open: s.open ?? { t1: true, t2: true }, lines: Array.isArray(s.lines) ? s.lines : [] }
    }
  } catch {
    /* start fresh */
  }
  return { board: EMPTY, open: { t1: true, t2: true }, lines: [] }
}

/** The court's size in pixels, for drawing lines in screen space. */
function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

interface Drag {
  /** a team's piece, or the ball */
  team: Team | 'ball'
  i: number
  x: number
  y: number
}

export function Clipboard() {
  useLightChrome()
  const nav = useNavigate()
  const { confirm } = useUI()
  const [{ board, open, lines }, setState] = useState(load)
  const [tool, setTool] = useState<Tool | null>(null)
  const [draft, setDraft] = useState<TacticLine | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  // the ball starts right above the logo every time the page opens (null = that spot); not saved
  const [ball, setBall] = useState<Pos>(null)
  const courtRef = useRef<HTMLDivElement>(null)
  const wide = useWide()
  const size = useSize(courtRef)
  const pillRefs = useRef<Record<Team, HTMLDivElement | null>>({ t1: null, t2: null })

  useEffect(() => localStorage.setItem(KEY, JSON.stringify({ board, open, lines })), [board, open, lines])

  const addLine = (l: TacticLine) => setState((s) => ({ ...s, lines: [...s.lines, l] }))
  const undoLine = () => setState((s) => ({ ...s, lines: s.lines.slice(0, -1) }))
  const clearLines = async () => {
    if (lines.length && (await confirm({ title: '清除所有線條？', message: '棋子和球的位置不受影響。', confirmText: '清除', danger: true }))) {
      setState((s) => ({ ...s, lines: [] }))
    }
  }

  const setBoard = (f: (b: Board) => Board) => setState((s) => ({ ...s, board: f(s.board) }))
  const place = (team: Team, i: number, p: Pos) =>
    setBoard((b) => ({ ...b, [team]: b[team].map((q, j) => (j === i ? p : q)) }))
  const toggle = (team: Team) => setState((s) => ({ ...s, open: { ...s.open, [team]: !s.open[team] } }))

  // while dragging, follow the pointer anywhere on the page; drop on release
  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent) => setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY } : d))
    const up = (e: PointerEvent) => {
      const d = drag
      setDrag(null)
      const inside = (el: Element | null) => {
        if (!el) return false
        const r = el.getBoundingClientRect()
        return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
      }
      const c = courtRef.current?.getBoundingClientRect()
      if (!c) return
      const sx = (e.clientX - c.left) / c.width
      const sy = (e.clientY - c.top) / c.height
      const { x, y } = fromScreen(sx, sy, wide)
      const clamped = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) }
      // the ball always stays on the court
      if (d.team === 'ball') return setBall(clamped)
      // back into its own (open) pill
      if (open[d.team] && inside(pillRefs.current[d.team])) return place(d.team, d.i, null)
      const wasOnCourt = board[d.team][d.i] !== null
      // dropped well off the court: a piece from the pill goes back; one on the court stays at the edge
      if (!wasOnCourt && (sx < -0.03 || sx > 1.03 || sy < -0.03 || sy > 1.03)) return
      place(d.team, d.i, clamped)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    const cancel = () => setDrag(null)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.team, drag?.i])

  const startDrag = (team: Team | 'ball', i: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    setDrag({ team, i, x: e.clientX, y: e.clientY })
  }

  const reset = async () => {
    if (![...board.t1, ...board.t2].some(Boolean)) return setBall(null)
    if (await confirm({ title: '棋子全部收回？', message: '場上的棋子會回到收納條，球回到中場。', confirmText: '收回' })) {
      setState((s) => ({ ...s, board: EMPTY }))
      setBall(null)
    }
  }

  // 錄影 draws the board from this same state; a held piece is placed where the finger is
  const rec = useTacticRecording(() => {
    let held = null
    const c = courtRef.current?.getBoundingClientRect()
    if (drag && c) {
      const p = fromScreen((drag.x - c.left) / c.width, (drag.y - c.top) / c.height, wide)
      held = { team: drag.team, i: drag.i, ...p }
    }
    return { board, ball, lines, draft, held }
  }, wide)

  const isDragging = (team: Team | 'ball', i: number) => drag?.team === team && drag.i === i

  return (
    <div className="cb-page">
      <header className="gmap-head light">
        <button className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">CLIPBOARD</span>
          <span className="gmap-sub">戰術版</span>
        </h1>
        <button className="head-text-btn" onClick={reset}>收回</button>
      </header>

      <div className="cb-board">
        <div className="cb-court" ref={courtRef}>
          <Court wide={wide} />
          <span className="cb-logo" aria-hidden>HOOPER.<br />RALLY.</span>
          <LinesLayer lines={lines} draft={draft} size={size} wide={wide} />

          <span
            className={'cb-ball' + (ball ? '' : ' home') + (isDragging('ball', 0) ? ' lifted' : '')}
            style={ball ? { left: `${toScreen(ball, wide).x * 100}%`, top: `${toScreen(ball, wide).y * 100}%` } : undefined}
            onPointerDown={startDrag('ball', 0)}
            role="img"
            aria-label="籃球"
          >
            <BallArt />
          </span>

          {(['t1', 't2'] as Team[]).map((team) =>
            board[team].map((p, i) =>
              p ? (
                <span
                  key={`${team}${i}`}
                  className={`cb-piece ${team}` + (isDragging(team, i) ? ' lifted' : '')}
                  style={{ left: `${toScreen(p, wide).x * 100}%`, top: `${toScreen(p, wide).y * 100}%` }}
                  onPointerDown={startDrag(team, i)}
                  role="img"
                  aria-label={`${team === 't1' ? 'T1' : 'T2'} ${NUMS[i]} 號`}
                >
                  {NUMS[i]}
                </span>
              ) : null,
            ),
          )}

          {tool && <DrawPad tool={tool} wide={wide} onDraft={setDraft} onCommit={addLine} />}
          <PenPill tool={tool} setTool={setTool} canUndo={lines.length > 0} onUndo={undoLine} onClear={clearLines}>
            <RecordButton rec={rec} />
          </PenPill>

          {(['t1', 't2'] as Team[]).map((team) => (
            <div
              key={team}
              ref={(el) => { pillRefs.current[team] = el }}
              className={`cb-pill ${team}` + (open[team] ? '' : ' closed')}
            >
              <button className="cb-fold" onClick={() => toggle(team)} aria-expanded={open[team]} aria-label={open[team] ? '收合' : '展開'}>
                <Chevron dir={team === 't1' ? 'left' : 'right'} />
              </button>
              <span className="cb-team">{team === 't1' ? 'T1' : 'T2'}</span>
              {/* always rendered so folding can animate; inert (and clipped) while folded */}
              <div className="cb-pill-items" inert={!open[team]}>
                <div className="cb-pill-inner">
                  {board[team].map((p, i) => (
                    <span key={i} className="cb-slot">
                      {p === null && (
                        <span
                          className={`cb-piece in-pill ${team}` + (isDragging(team, i) ? ' lifted' : '')}
                          onPointerDown={startDrag(team, i)}
                          role="img"
                          aria-label={`${team === 't1' ? 'T1' : 'T2'} ${NUMS[i]} 號（拖到球場上）`}
                        >
                          {NUMS[i]}
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
        <span className="cb-midline" aria-hidden />
      </div>

      <RecordLayers rec={rec} />

      {drag && (drag.team === 'ball' ? (
        <span className="cb-ball ghost" style={{ left: drag.x, top: drag.y }} aria-hidden><BallArt /></span>
      ) : (
        <span className={`cb-piece ghost ${drag.team}`} style={{ left: drag.x, top: drag.y }} aria-hidden>
          {NUMS[drag.i]}
        </span>
      ))}
    </div>
  )
}

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={dir === 'left' ? 'M15 4 7 12l8 8' : 'm9 4 8 8-8 8'} />
    </svg>
  )
}

function BallArt() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden>
      <circle cx="20" cy="20" r="19" fill="#ef7d22" />
      <circle cx="20" cy="20" r="19" fill="url(#cb-ball-shade)" />
      <defs>
        <radialGradient id="cb-ball-shade" cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset=".6" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".22" />
        </radialGradient>
      </defs>
      <g fill="none" stroke="#2a1608" strokeWidth="1.8">
        <circle cx="20" cy="20" r="19" />
        <path d="M1 20h38M20 1v38M7.5 6.5c5.2 4.6 5.2 22.4 0 27M32.5 6.5c-5.2 4.6-5.2 22.4 0 27" />
      </g>
    </svg>
  )
}

/**
 * The court in decimetres (FIBA, 15 m × 28 m), drawn upright: sidelines and baselines, centre line and
 * circle, and at each end the key (filled with the team colour), free-throw circle, backboard and rim,
 * the three-point line, and the hash marks on the sidelines. Lying down on wide screens.
 */
export function Court({ wide }: { wide: boolean }) {
  const end = (flip: boolean, color: string) => {
    const y = (v: number) => (flip ? 280 - v : v)
    const toward = flip ? 0 : 1 // arc sweep that bulges away from this baseline
    return (
      <g>
        <rect x="50.5" y={flip ? 280 - 58 : 0} width="49" height="58" className="cb-line" style={{ fill: color }} />
        <circle cx="75" cy={y(58)} r="18" className="cb-line" />
        {/* backboard + rim */}
        <path d={`M66 ${y(12)} H84 M75 ${y(12)} V${y(13.5)}`} className="cb-line" />
        <circle cx="75" cy={y(15.75)} r="2.25" className="cb-line" />
        {/* three-point line: straight in the corners, then the arc around the rim */}
        <path d={`M9 ${y(0)} V${y(29.9)} A67.5 67.5 0 0 ${1 - toward} 141 ${y(29.9)} V${y(0)}`} className="cb-line" />
        {/* hash marks on the sidelines, level with the top of the arc */}
        <path d={`M0 ${y(83.25)} h4 M150 ${y(83.25)} h-4`} className="cb-line" />
      </g>
    )
  }
  return (
    <svg className="cb-svg" viewBox={wide ? '0 0 280 150' : '0 0 150 280'} aria-label="籃球全場">
      {/* lying down: turn the upright drawing a quarter left, so T1's end is on the left */}
      <g transform={wide ? 'translate(0 150) rotate(-90)' : undefined}>
        {end(false, 'var(--t1)')}
        {end(true, 'var(--t2)')}
        <rect x="0" y="0" width="150" height="280" className="cb-line" />
        <path d="M0 140 H150" className="cb-line" />
        <circle cx="75" cy="140" r="18" className="cb-line" />
        {/* substitution marks outside the scorer's-table sideline */}
        <path d="M150 117.5 h5 M150 162.5 h5" className="cb-line" />
      </g>
    </svg>
  )
}
