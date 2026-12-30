import { useEffect } from 'react'
import { WORDMARK_LETTERS } from '../lib/wordmarkPath'

/**
 * Waiting and arrival animations, in the app's own line: white on red, thin strokes, one moving
 * dot. The dot is the ball, and it is the period of HOOPERALLY. (hoopers rally on a court).
 * All CSS (index.css, "loaders"); with reduced motion the pieces just appear.
 *
 *  - <WordmarkLoader>: HOOPERALLY. with its period dribbling, for real waits (a card, a video).
 *  - <Bounce>: that period alone, small, before a button's "…中" text.
 *  - <RallyOverlay>: 建立球局 / 儲存變更 — the court draws itself line by line, the ball dribbles on the
 *    centre circle for at least RALLY_MS.min, then lands and a ring spreads: a new game on the court.
 *  - <HoopDrop>: 加入球局 — a small hoop, the ball drops through.
 *  - <Skeleton*>: grey blocks shaped like the page that is still loading.
 */

/* ---------- the court, drawn in isometric like assets/court.webp ---------- */

const PX = 7 // px per metre
const L = 28
const W = 15
/** court metres (x along the length, y across, up off the floor) → picture */
function p(x: number, y: number, up = 0): string {
  const sx = (x + y) * 0.866 * PX
  const sy = (y - x) * 0.5 * PX - up * PX
  return `${sx.toFixed(1)} ${sy.toFixed(1)}`
}
/** a circle on the floor (or `up` off it), from angle a0 to a1 (degrees) */
function arc(cx: number, cy: number, r: number, a0 = 0, a1 = 360, up = 0): string {
  const n = Math.max(8, Math.round(Math.abs(a1 - a0) / 10))
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180
    return p(cx + r * Math.cos(a), cy + r * Math.sin(a), up)
  })
  return 'M' + pts.join(' L')
}
function end(flip: boolean): string[] {
  const m = (x: number) => (flip ? L - x : x)
  // arcs open toward the centre line, and always run from the y = 0 side to the y = W side
  const k = (a: number) => (flip ? 180 - a : a)
  return [
    // three-point line
    `M${p(m(0), 0.9)} L${p(m(1.6), 0.9)} ` + arc(m(1.6), 7.5, 6.6, k(-90), k(90)).replace('M', 'L') + ` L${p(m(0), 14.1)}`,
    // the key and its free-throw half circle
    `M${p(m(0), 5.55)} L${p(m(5.8), 5.55)} L${p(m(5.8), 9.45)} L${p(m(0), 9.45)}`,
    arc(m(5.8), 7.5, 1.8, k(-90), k(90)),
    // post, arm, board, rim
    `M${p(m(-1), 7.5)} L${p(m(-1), 7.5, 3.9)} L${p(m(0.35), 7.5, 3.9)}`,
    `M${p(m(0.35), 6.6, 3.3)} L${p(m(0.35), 8.4, 3.3)} L${p(m(0.35), 8.4, 4.5)} L${p(m(0.35), 6.6, 4.5)} Z`,
    arc(m(0.8), 7.5, 0.45, 0, 360, 3.05),
  ]
}
/** In drawing order: the floor, the middle, then each end. */
const COURT_LINES = [
  `M${p(0, 0)} L${p(L, 0)} L${p(L, W)} L${p(0, W)} Z`,
  `M${p(14, 0)} L${p(14, W)}`,
  arc(14, 7.5, 1.8),
  ...end(false),
  ...end(true),
]
const [CX, CY] = p(14, 7.5).split(' ').map(Number) // centre spot, where the ball dribbles

function Court() {
  return (
    <svg className="court-svg" viewBox="-14 -114 290 176" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
        {COURT_LINES.map((d, i) => (
          <path key={i} d={d} pathLength={1} className="court-line" style={{ animationDelay: `${i * 45}ms` }} />
        ))}
      </g>
      {/* the ripple and shadow are circles on the floor, so they're flattened like it */}
      <g transform={`translate(${CX} ${CY}) scale(1 .58)`}>
        <circle className="court-ripple" r="16" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <circle className="court-shadow" r="4.2" fill="currentColor" />
      </g>
      <g transform={`translate(${CX} ${CY - 3.4})`}>
        <circle className="court-ball" r="3.4" fill="currentColor" />
      </g>
    </svg>
  )
}

export type RallyPhase = 'working' | 'done' | 'leaving' | 'failed'
/**
 * How long each phase plays, in ms (GameForm waits these out; the CSS uses the same numbers).
 * min: the court is always drawn in full and the ball always dribbles a while, however quick the
 * server is (the same for creating, editing and failing: it reads as one calm moment).
 */
export const RALLY_MS = { min: 3200, done: 900, leave: 320, fail: 1100 }

/** 建立球局 / 儲存變更: full-screen, the app's red, the court in the middle. */
export function RallyOverlay({ phase, working, done, failed }: { phase: RallyPhase; working: string; done: string; failed: string }) {
  const text = phase === 'working' ? working : phase === 'failed' ? failed : done
  return (
    <div className={`rally rally-${phase}`} role="status" aria-live="polite">
      <Court />
      <p className="rally-text">
        <span key={phase === 'leaving' ? 'done' : phase}>{text}</span>
      </p>
    </div>
  )
}

/**
 * Opening the app, after the HOOPERALLY. cover: the court draws itself, the ball drops onto the
 * centre spot, bounces once and settles, a ring spreads, and it all fades into the app (which is
 * already drawn underneath). Tap to skip.
 */
export const INTRO_MS = 2700

export function CourtIntro({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, INTRO_MS)
    return () => clearTimeout(t)
  }, [onDone])
  return (
    <div className="intro" onClick={onDone} aria-hidden>
      <Court />
    </div>
  )
}

/* ---------- the wordmark ---------- */

/** HOOPERALLY. with its period dribbling. */
export function WordmarkLoader({ label, className = '' }: { label?: string; className?: string }) {
  return (
    <div className={'wm-loader ' + className} role="status" aria-live="polite">
      <svg className="wm-svg" viewBox="0 -22 332 47" aria-label="HOOPERALLY.">
        <path d={WORDMARK_LETTERS} fill="currentColor" />
        <circle className="wm-dot" cx="328.3" cy="20.8" r="3.4" fill="currentColor" />
      </svg>
      {label && <span className="wm-label">{label}</span>}
    </div>
  )
}

/** The period alone, bouncing, for inside a button. */
export function Bounce() {
  return <span className="bounce" aria-hidden><i /></span>
}

/** 加入球局 succeeded: a small hoop, the ball drops through it. */
export function HoopDrop() {
  return (
    <svg className="hoop-drop" viewBox="0 0 30 32" width="30" height="32" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="1" width="24" height="15" rx="1.5" />
        <rect x="10.5" y="7" width="9" height="6" />
        <path className="hd-net" d="M8 16 L10.5 27 H19.5 L22 16 M12 16 L13 27 M18 16 L17 27" />
      </g>
      <circle className="hd-ball" cx="15" cy="10" r="3" fill="currentColor" />
      <ellipse cx="15" cy="16" rx="7.5" ry="1.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  )
}
export const HOOP_MS = 1400

/* ---------- skeletons ---------- */

/** One grey block. */
export function Skel({ w, h, round, className = '' }: { w?: number | string; h?: number | string; round?: boolean; className?: string }) {
  return <span className={'skel' + (round ? ' round' : '') + (className ? ' ' + className : '')} style={{ width: w, height: h }} aria-hidden />
}

/** 球友檔案 while the person is fetched: avatar, name, stats, a card. */
export function ProfileSkeleton() {
  return (
    <div className="skel-profile" role="status" aria-label="載入中">
      <Skel w={104} h={104} round />
      <Skel w={150} h={22} />
      <Skel w={96} h={14} />
      <div className="skel-row">
        <Skel h={64} />
        <Skel h={64} />
        <Skel h={64} />
      </div>
      <Skel w="100%" h={140} />
      <Skel w="100%" h={92} />
    </div>
  )
}

/** A chat while the other person is fetched: a few bubbles on each side. */
export function ChatSkeleton() {
  return (
    <div className="skel-chat" role="status" aria-label="載入中">
      <div className="skel-chat-head">
        <Skel w={44} h={44} round />
        <Skel w={120} h={16} />
      </div>
      <Skel className="skel-bubble" w="58%" h={40} />
      <Skel className="skel-bubble mine" w="44%" h={40} />
      <Skel className="skel-bubble" w="66%" h={58} />
      <Skel className="skel-bubble mine" w="36%" h={40} />
    </div>
  )
}

/** 好友 / search results: rows of an avatar and two lines, like .person-row. */
export function PeopleSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skel-people" role="status" aria-label="載入中">
      {Array.from({ length: rows }, (_, i) => (
        <div className="skel-person" key={i}>
          <Skel w={42} h={42} round />
          <div className="skel-lines">
            <Skel w={`${[46, 38, 54, 42][i % 4]}%`} h={15} />
            <Skel w={`${[28, 34, 24, 30][i % 4]}%`} h={11} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** 聊天室 list: conversation cards, an avatar, a name and the last line. */
export function ThreadsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="thread-cards" role="status" aria-label="載入中">
      {Array.from({ length: rows }, (_, i) => (
        <div className="thread-card skel-thread" key={i}>
          <Skel w={56} h={56} round />
          <div className="skel-lines">
            <Skel w={`${[44, 36, 52, 40][i % 4]}%`} h={16} />
            <Skel w={`${[78, 64, 70, 58][i % 4]}%`} h={12} />
          </div>
          <Skel w={34} h={12} />
        </div>
      ))}
    </div>
  )
}

/** 分享球局 search: round avatars with a name under each, like .share-grid. */
export function ShareSkeleton({ count = 6 }: { count?: number }) {
  return (
    <ul className="share-grid" role="status" aria-label="載入中">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="skel-share">
          <Skel w={72} h={72} round />
          <Skel w={56} h={13} />
        </li>
      ))}
    </ul>
  )
}

/** 球局資訊 while a shared game is fetched: its title, the card, the button. */
export function GameSkeleton() {
  return (
    <div className="skel-game" role="status" aria-label="載入中">
      <Skel w="62%" h={26} />
      <Skel w="40%" h={14} />
      <Skel w="100%" h={300} />
      <Skel w="100%" h={52} />
    </div>
  )
}

/** True when the phone asks for less motion: the animations then end at once. */
export function lessMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
