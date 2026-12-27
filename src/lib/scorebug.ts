/**
 * 賽事錄影 SCOREBUG: the game's state (names, format, score, clocks, timeouts) and the drawing of one
 * video frame — the camera picture, the HOOPERALLY. × joji mark top right and the scorebug at the
 * bottom. The page shows that same canvas and records it, so what is on screen is what is in the video.
 *
 * The scorebug is laid out in "bug units" (532 × 151, the design's pixels) and scaled to the frame.
 * Its parts can be turned off one by one (`show`); the rest close up around what is left.
 */
import { formatClock, tenths } from './gameClock'
import { DBJ_ASPECT } from './brand'

export type Side = 'away' | 'home'
export type Periods = 1 | 2 | 4
/** the scorebug's look: the white card, a flat broadcast bar, or a small block in the corner */
export type BugStyle = 'classic' | 'bar' | 'stack'

export const BUG_STYLES: { k: BugStyle; label: string }[] = [
  { k: 'classic', label: '經典' },
  { k: 'bar', label: '橫條' },
  { k: 'stack', label: '直排' },
]

/** the scorebug's parts that can be turned off (the score and the team names always show) */
export interface Show {
  clock: boolean
  period: boolean
  /** needs the clock: the shot clock runs with it */
  shot: boolean
  timeouts: boolean
  game: boolean
}

export interface Bug {
  style: BugStyle
  game: string
  away: string
  home: string
  /** timeouts each team has */
  timeouts: number
  periods: Periods
  /** one period, in minutes */
  minutes: number
  /** shot clock in seconds */
  shot: number
  show: Show
  score: Record<Side, number>
  /** timeouts taken */
  used: Record<Side, number>
  /** 0-based; === periods means overtime */
  period: number
  /** ms left while the clock is stopped */
  left: number
  /** while running: when (Date.now()) the clock hits zero */
  endAt: number | null
  /** the game clock's ms-left when the shot clock was last reset */
  shotAnchor: number
  /** the team that called the timeout now being taken: shown until play goes on */
  timeoutBy: Side | null
  /** each team's colour (#rrggbb): its name, score pill, three's panel and timeout bars */
  colors: Record<Side, string>
}

const KEY = 'hooperally.gamecam'
const OT_MINUTES = 5

/** longest team name, in characters (Chinese ones stack upright beside the score) */
export const TEAM_MAX = 5

export const DEFAULT_BUG: Bug = {
  style: 'classic',
  game: '',
  away: '',
  home: '',
  timeouts: 2,
  periods: 4,
  minutes: 12,
  shot: 24,
  show: { clock: true, period: true, shot: true, timeouts: true, game: true },
  score: { away: 0, home: 0 },
  used: { away: 0, home: 0 },
  period: 0,
  left: 12 * 60_000,
  endAt: null,
  shotAnchor: 12 * 60_000,
  timeoutBy: null,
  colors: { away: '#3d82dc', home: '#b83c3a' },
}

/** the colours a team can pick (all dark enough for white numbers on them) */
export const TEAM_COLORS: { c: string; label: string }[] = [
  { c: '#3d82dc', label: '藍' },
  { c: '#b83c3a', label: '紅' },
  { c: '#24407a', label: '深藍' },
  { c: '#1fa3a8', label: '青' },
  { c: '#2f9e5b', label: '綠' },
  { c: '#7a4fd0', label: '紫' },
  { c: '#d6457f', label: '粉' },
  { c: '#e0702a', label: '橘' },
  { c: '#c99a2e', label: '金' },
  { c: '#2a2a2a', label: '黑' },
]
const HEX = /^#[0-9a-f]{6}$/i
/** a saved or picked colour, or the team's default when it isn't one */
export const teamColorOr = (c: unknown, side: Side) => (typeof c === 'string' && HEX.test(c) ? c.toLowerCase() : DEFAULT_BUG.colors[side])

export function loadBug(): Bug {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Bug> | null
    if (!raw) return DEFAULT_BUG
    const b = { ...DEFAULT_BUG, ...raw }
    b.show = { ...DEFAULT_BUG.show, ...raw.show }
    b.colors = { away: teamColorOr(raw.colors?.away, 'away'), home: teamColorOr(raw.colors?.home, 'home') }
    // saved before the parts could be turned off, when a shot clock of 0 meant "no shot clock"
    if (!b.shot) b.show = { ...b.show, shot: false }
    if (!b.shot) b.shot = DEFAULT_BUG.shot
    if (!BUG_STYLES.some((s) => s.k === b.style)) b.style = DEFAULT_BUG.style
    b.away = [...b.away].slice(0, TEAM_MAX).join('')
    b.home = [...b.home].slice(0, TEAM_MAX).join('')
    // a clock that ran out while the page was closed
    if (b.endAt !== null && b.endAt <= Date.now()) return { ...b, left: 0, endAt: null }
    return b
  } catch {
    return DEFAULT_BUG
  }
}
export const saveBug = (b: Bug) => localStorage.setItem(KEY, JSON.stringify(b))
export const hasSavedBug = () => localStorage.getItem(KEY) !== null

/* ---------- clocks ---------- */

const PERIOD_NAMES = ['1ST', '2ND', '3RD', '4TH']
export const periodName = (i: number, periods: number) => (i >= periods ? 'OT' : PERIOD_NAMES[i])
export const periodMs = (b: Bug, period = b.period) => (period >= b.periods ? Math.min(OT_MINUTES, b.minutes) : b.minutes) * 60_000
export const clockLeft = (b: Bug, t: number) => (b.endAt !== null ? Math.max(0, b.endAt - t) : b.left)
export const shotOn = (b: Bug) => b.show.clock && b.show.shot
/** null when the shot clock is off */
export const shotLeft = (b: Bug, left: number) => (shotOn(b) ? Math.max(0, b.shot * 1000 - (b.shotAnchor - left)) : null)
/** game-clock ms-left at which the shot clock runs out (≤ 0: not before the period ends) */
export const shotEnd = (b: Bug) => b.shotAnchor - b.shot * 1000

export function toggleClock(b: Bug, t: number): Bug {
  if (b.endAt !== null) return { ...b, left: clockLeft(b, t), endAt: null }
  if (b.left <= 0) return b
  // a shot clock that ran out starts full again
  const out = (shotLeft(b, b.left) ?? 1) <= 0
  return { ...b, endAt: t + b.left, shotAnchor: out ? b.left : b.shotAnchor, timeoutBy: null }
}
export const pause = (b: Bug, t: number): Bug => (b.endAt !== null ? { ...b, left: clockLeft(b, t), endAt: null } : b)
export const resetShot = (b: Bug, t: number): Bug => ({ ...b, shotAnchor: clockLeft(b, t) })
/** to the start of `period`, clock stopped and full */
export function toPeriod(b: Bug, period: number): Bug {
  const ms = periodMs(b, period)
  return { ...b, period, left: ms, endAt: null, shotAnchor: ms, timeoutBy: null }
}
export const nextPeriod = (b: Bug) => toPeriod(b, (b.period + 1) % (b.periods + 1))

/* ---------- drawing ---------- */

export const FRAME = { w: 1920, h: 1080 }
const BW = 532
const BH = 151
const INK = '#161616'
/** the timeout bars' track on each side, and the gap between bars, in bug units */
const TO_TRACK = 110
const TO_GAP = 5
export const BLUE = '#3d82dc'
export const RED = '#b83c3a'

/** #rrggbb mixed with #rrggbb: `k` = 0 is `a`, 1 is `b` */
function mix(a: string, b: string, k: number): string {
  const n = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
  return '#' + [0, 1, 2].map((i) => Math.round(n(a, i) + (n(b, i) - n(a, i)) * k).toString(16).padStart(2, '0')).join('')
}
/**
 * A team's shades: `pill` is its score pill's gradient (from the card's edge in to the centre box),
 * `deep` the far end of its three's panel. The default blue and red keep the design's own shades.
 */
function shades(b: Bug, side: Side): { pill: [string, string]; deep: string } {
  const c = b.colors[side]
  if (side === 'away' && c === '#3d82dc') return { pill: ['#3e86e0', '#55699c'], deep: '#22508f' }
  if (side === 'home' && c === '#b83c3a') return { pill: ['#c2413a', '#87516a'], deep: '#7a2523' }
  return { pill: [mix(c, '#ffffff', 0.04), mix(mix(c, '#5a5f78', 0.45), '#000000', 0.08)], deep: mix(c, '#000000', 0.4) }
}
const DISPLAY = '"Dela Gothic One", "Chiron Hei HK", sans-serif'

/** whether the strip under the scores (timeouts, game name) shows */
const hasStrip = (b: Bug) => b.show.timeouts || b.show.game
/** the scorebug's size in its own units (each style has its own): it changes with what it shows */
export function bugSize(b: Bug): { w: number; h: number } {
  if (b.style === 'bar') return barLayout(b)
  if (b.style === 'stack') return stackLayout(b)
  return { w: BW, h: hasStrip(b) ? BH : 115 }
}

/** the portrait page's big scorebug, to score with: always the classic card (the others are too small to tap) */
export const asPanel = (b: Bug): Bug => (b.style === 'classic' ? b : { ...b, style: 'classic' })

/** how much bigger than the design the scorebug is drawn: a sideways frame, and an upright one */
const BUG_GROW = 1.2
const BUG_GROW_TALL = 1.7

export interface Box {
  x: number
  y: number
  /** bug units → pixels */
  k: number
  w: number
  h: number
}

/**
 * Where the scorebug sits in the frame, its bottom edge near the bottom: the card and the bar centred,
 * the block in the bottom-right corner (bottom-left is under the page's SCOREBUG button). Its scale stays put when parts are turned off; it just gets smaller.
 */
export function bugBox(b: Bug, w = FRAME.w, h = FRAME.h): Box {
  const s = bugSize(b)
  // an upright frame is narrow: there it takes more of the width, so its names stay readable
  const g = h > w ? BUG_GROW_TALL : BUG_GROW
  const k = g * (b.style === 'bar' ? (w * BAR_SHARE) / BAR_FULL : b.style === 'stack' ? (w * 0.2) / ST.w : (w * 0.345) / BW)
  const x = b.style === 'stack' ? w * 0.965 - s.w * k : (w - s.w * k) / 2
  return { x, y: h - h * 0.055 - s.h * k, k, w: s.w * k, h: s.h * k }
}

/** What the centre box shows, and where (bug units). */
function centre(b: Bug, shot: boolean) {
  const clock = b.show.clock
  const period = b.show.period
  // with the clock, period and shot clock share a row under it; without, they have the box to themselves
  const y = clock ? 92 : 57
  const both = period && shot
  return { clock, period, shot, y, big: !clock, periodX: both ? 238 : 266, shotX: both ? 303 : 266 }
}

type Rect = { left: number; top: number; width: number; height: number }

export interface Hits {
  away: Rect
  home: Rect
  clock: Rect | null
  period: Rect | null
  shot: Rect | null
  awayTO: Rect | null
  homeTO: Rect | null
  /** opens the settings */
  game: Rect | null
}

/** The scorebug's tap targets, in fractions of the scorebug (for the buttons laid over the canvas). */
export function bugHits(b: Bug): Hits {
  if (b.style === 'bar') return barHits(b)
  if (b.style === 'stack') return stackHits(b)
  const { h } = bugSize(b)
  const r = (x: number, y: number, w: number, hh: number): Rect => ({ left: x / BW, top: y / h, width: w / BW, height: hh / h })
  const c = centre(b, shotOn(b))
  const rowTop = c.clock ? 74 : 0
  const rowH = c.clock ? 40 : 114
  const split = c.period && c.shot
  return {
    away: r(0, 0, 195, 112),
    home: r(337, 0, 195, 112),
    clock: c.clock ? r(195, 0, 142, 74) : null,
    period: c.period ? r(195, rowTop, split ? 76 : 142, rowH) : null,
    shot: c.shot ? r(split ? 271 : 195, rowTop, split ? 66 : 142, rowH) : null,
    awayTO: b.show.timeouts ? r(0, 114, 136, 37) : null,
    homeTO: b.show.timeouts ? r(396, 114, 136, 37) : null,
    game: hasStrip(b) ? r(136, 114, 260, 37) : null,
  }
}

export interface Brand {
  wordmark: HTMLImageElement
  credit: HTMLImageElement
}

/** Paints one frame: camera (cover-fit, `zoom` = extra digital zoom), the brand mark and the scorebug. */
export function drawFrame(ctx: CanvasRenderingContext2D, video: HTMLVideoElement | null, zoom: number, brand: Brand | null, b: Bug, t: number) {
  const { w, h } = FRAME
  ctx.fillStyle = '#0c0c0c'
  ctx.fillRect(0, 0, w, h)
  if (video && video.videoWidth && video.readyState >= 2) {
    const s = Math.max(w / video.videoWidth, h / video.videoHeight) * zoom
    const dw = video.videoWidth * s
    const dh = video.videoHeight * s
    ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh)
  }
  ctx.drawImage(overlay(brand, b, t), 0, 0)
}

/*
 * The brand mark and the scorebug change a few times a second at most (the clock's text), but are
 * costly to paint (blurred shadows, gradients). They are painted once onto a see-through layer and
 * repainted only when something they show changes; each frame just copies the layer over the camera.
 */
let layer: HTMLCanvasElement | null = null
let layerKey = ''
/** bumped when web fonts finish loading, so text painted with a fallback font is painted again */
let fontGen = 0
let layerFontGen = -1
/** Call when font files have finished loading (also done on the browser's own loadingdone event). */
export const fontsChanged = () => {
  fontGen++
}
if (typeof document !== 'undefined') document.fonts?.addEventListener('loadingdone', fontsChanged)

/** Everything the scorebug shows, as text: when it changes, the scorebug is painted again. */
function bugKey(b: Bug, t: number): string {
  const left = clockLeft(b, t)
  const shot = shotLeft(b, left)
  trackScores(b, t)
  return [
    fontGen, rollKey(t),
    b.game, b.away, b.home, b.score.away, b.score.home,
    formatClock(left), left === 0, b.period, b.periods,
    shot === null ? '-' : (tenths(shot) ?? Math.ceil(shot / 1000)), shot !== null && shot <= 5000,
    b.timeouts, b.used.away, b.used.home, Object.values(b.show).join(''), b.style, b.timeoutBy,
    b.colors.away, b.colors.home,
  ].join('|')
}

function overlay(brand: Brand | null, b: Bug, t: number): HTMLCanvasElement {
  const key = [bugKey(b, t), brand?.wordmark.complete, brand?.credit.complete].join('|')
  // Safari keeps the fallback font a canvas picked before a font file arrived, even once it has:
  // after fonts load, paint on a fresh canvas
  if (layerFontGen !== fontGen) {
    layer = null
    layerFontGen = fontGen
  }
  if (!layer) {
    layer = document.createElement('canvas')
    layer.width = FRAME.w
    layer.height = FRAME.h
  }
  if (key !== layerKey) {
    layerKey = key
    const ctx = layer.getContext('2d')!
    ctx.clearRect(0, 0, FRAME.w, FRAME.h)
    if (brand) drawBrand(ctx, brand)
    drawBug(ctx, b, t, bugBox(b))
  }
  return layer
}

/**
 * A video scored after the fact (賽事錄影's 匯入): the brand mark and / or the scorebug alone on a
 * clear `w` × `h` frame, as they'd show over that video at time `t`. Pass `brand` null for the
 * scorebug only, or `b` null for the brand only.
 */
export function paintOverlay(ctx: CanvasRenderingContext2D, brand: Brand | null, b: Bug | null, t: number, w: number, h: number) {
  ctx.clearRect(0, 0, w, h)
  if (brand) drawBrand(ctx, brand, w)
  if (b) drawBug(ctx, b, t, bugBox(b, w, h))
}

/** What the scorebug shows at `t`, as text: it needs painting again when this changes. */
export const overlayKey = (b: Bug, t: number) => bugKey(b, t)

/** room round the big scorebug for its shadow, in bug units */
export const PANEL_PAD = 14

/**
 * The scorebug on its own, filling `canvas` (sized to the bug plus PANEL_PAD round it): the big one
 * under the picture when the phone is upright. Painted only when something on it changes, and (for
 * Safari, see `overlay`) through a fresh canvas after fonts load.
 */
const panels = new WeakMap<HTMLCanvasElement, { key: string; gen: number; scratch: HTMLCanvasElement }>()
export function paintPanel(canvas: HTMLCanvasElement, b: Bug, t: number) {
  const key = [bugKey(b, t), canvas.width, canvas.height].join('|')
  let p = panels.get(canvas)
  if (p && p.key === key) return
  if (!p || p.gen !== fontGen) {
    p = { key: '', gen: fontGen, scratch: document.createElement('canvas') }
    panels.set(canvas, p)
  }
  p.key = key
  const { scratch } = p
  scratch.width = canvas.width
  scratch.height = canvas.height
  const size = bugSize(b)
  const k = canvas.width / (size.w + PANEL_PAD * 2)
  const sc = scratch.getContext('2d')!
  drawBug(sc, b, t, { x: PANEL_PAD * k, y: PANEL_PAD * k, k, w: size.w * k, h: size.h * k })
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(scratch, 0, 0)
}

/** HOOPERALLY. | joji, top right (positions from the design, 1544 px wide; scaled to a frame `w` wide). */
function drawBrand(ctx: CanvasRenderingContext2D, { wordmark, credit }: Brand, w = FRAME.w) {
  const k = w / 1544
  const cy = 57 * k
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.35)'
  ctx.shadowBlur = 8 * k
  if (wordmark.complete && wordmark.naturalWidth) {
    const ww = 173 * k
    const wh = (ww * 25) / 332
    ctx.drawImage(wordmark, 1175 * k, cy - wh / 2, ww, wh)
  }
  ctx.fillStyle = '#fff'
  ctx.fillRect(1363 * k, cy - 21 * k, 2 * k, 42 * k)
  if (credit.complete && credit.naturalWidth) {
    const ch = 40.3 * k
    const cw = ch * DBJ_ASPECT
    ctx.drawImage(credit, 1383 * k, cy - ch / 2, cw, ch)
  }
  ctx.restore()
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number | number[]) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

/** Text whose digits each take the same width, so a running clock doesn't wobble. Centred on (cx, cy). */
function mono(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number) {
  // measured against the baseline it is drawn on (the height depends on it)
  ctx.textBaseline = 'alphabetic'
  const m = ctx.measureText('0')
  const cell = m.width
  const widths = [...text].map((c) => (/\d/.test(c) ? cell : ctx.measureText(c).width))
  let x = cx - widths.reduce((a, v) => a + v, 0) / 2
  const y = cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2
  ctx.textAlign = 'center'
  ;[...text].forEach((c, i) => {
    ctx.fillText(c, x + widths[i] / 2, y)
    x += widths[i]
  })
}

const CJK = /[⺀-鿿豈-﫿＀-￯]/

/*
 * A score that changes rolls like a slot machine's reel (the broadcast look): the new number drops
 * in from above while the old one falls out below (a point taken away rolls the other way), each
 * changed digit on its own reel, the left one landing a moment before the right, with a small
 * overshoot as it lands. Painted into the frame itself, so the recording has it too.
 */
const ROLL_MS = 520
/** how much later each changed digit to the right starts, in parts of the roll */
const ROLL_STAGGER = 0.14
const rolls: Partial<Record<Side, { from: number; to: number; at: number }>> = {}
const seen: Partial<Record<Side, number>> = {}

/*
 * A three (the +3 button: the score goes up by 3 at once): a slanted team-colour panel with a white
 * edge sweeps over its team's part of the scorebug; a single slanted 3 steps quickly across it, each
 * new one in as the last fades away (3 · 3 · 3 …); then the panel sweeps on out the same way, and the
 * score under it has already gone up by 3. About 0.9 s in all.
 */
const THREE = { in: 170, lead: 45, run: 120, runFor: 580, outAt: 730, out: 190 }
const THREE_MS = THREE.outAt + THREE.out + THREE.lead
const threes: Partial<Record<Side, number>> = {}

/** A video scored after the fact: score changes come from its timeline (setScoreMotion), not from what was seen last. */
let timeline = false

/**
 * For a video scored after the fact, which can be played, stopped and jumped around: each team's
 * last score change at or before the moment shown ({ from, to, at }, `at` on the same clock as the
 * frames), so the roll and the three play as they would have live, wherever the video is. null: back
 * to noticing changes as they come (live recording).
 */
export function setScoreMotion(m: Partial<Record<Side, { from: number; to: number; at: number }>> | null) {
  timeline = m !== null
  for (const side of ['away', 'home'] as const) {
    const x = m?.[side]
    seen[side] = undefined
    if (!x) {
      rolls[side] = undefined
      threes[side] = undefined
    } else if (x.to - x.from === 3) {
      threes[side] = x.at
      rolls[side] = { from: x.from, to: x.to, at: x.at + THREE.outAt }
    } else {
      threes[side] = undefined
      rolls[side] = { ...x }
    }
  }
}

/** Notes score changes (the first score seen doesn't roll) and threes. */
/**
 * AWAY and HOME trade places: names, colours, scores, timeouts used and a timeout being shown. The
 * scores are noted as already seen, so trading them plays no roll (nor a three, for 10 → 13).
 */
export function swapSides(b: Bug): Bug {
  const was = { ...seen }
  seen.away = was.home
  seen.home = was.away
  delete rolls.away
  delete rolls.home
  delete threes.away
  delete threes.home
  const other = (s: Side | null) => (s === 'away' ? 'home' : s === 'home' ? 'away' : null)
  return {
    ...b,
    away: b.home,
    home: b.away,
    colors: { away: b.colors.home, home: b.colors.away },
    score: { away: b.score.home, home: b.score.away },
    used: { away: b.used.home, home: b.used.away },
    timeoutBy: other(b.timeoutBy),
  }
}

function trackScores(b: Bug, t: number) {
  if (timeline) return
  for (const side of ['away', 'home'] as const) {
    const v = b.score[side]
    const was = seen[side]
    seen[side] = v
    if (was === undefined || was === v) continue
    if (v - was === 3) {
      threes[side] = t
      // the score rolls up as the panel wipes away
      rolls[side] = { from: was, to: v, at: t + THREE.outAt }
    } else {
      // any other change ends a three still showing
      threes[side] = undefined
      rolls[side] = { from: was, to: v, at: t }
    }
  }
}

/** how far each side's roll and three have got (for the repaint key): '' when nothing is moving */
function rollKey(t: number): string {
  return (['away', 'home'] as const)
    .map((s) => {
      const r = rolls[s]
      const th = threes[s]
      return [r && t - r.at < ROLL_MS ? Math.floor(t - r.at) : '', th !== undefined && t - th < THREE_MS ? Math.floor(t - th) : ''].join(':')
    })
    .join(',')
}

const outCubic = (p: number) => 1 - (1 - p) ** 3
const clamp01 = (p: number) => Math.min(1, Math.max(0, p))

/**
 * The three's panel over a team's part of the scorebug (x, y, w, h, in bug units), coming in from the
 * left (`fromLeft`) or the right and leaving the same way it went, a white edge just ahead of it in and
 * just behind it out. The 3s step across in the same direction.
 */
function drawThree(ctx: CanvasRenderingContext2D, b: Bug, side: Side, t: number, x: number, y: number, w: number, h: number, fromLeft = true) {
  const at = threes[side]
  if (at === undefined) return
  const e = t - at
  if (e < 0 || e >= THREE_MS) return
  const slant = h * 0.38
  const X = (d: number) => (fromLeft ? x + d : x + w - d)
  // a slanted slab between a trailing and a leading edge, measured from where it comes in
  const slab = (trail: number, lead: number) => {
    ctx.beginPath()
    ctx.moveTo(X(trail), y + h)
    ctx.lineTo(X(trail + slant), y)
    ctx.lineTo(X(lead + slant), y)
    ctx.lineTo(X(lead), y + h)
    ctx.closePath()
  }
  const span = w + slant * 2
  const edges = (e: number) => [
    -slant + span * outCubic(clamp01((e - THREE.outAt) / THREE.out)) - 2,
    -slant + span * outCubic(clamp01(e / THREE.in)),
  ] as const
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()

  // the white edge: leads in, trails out
  ctx.fillStyle = '#fff'
  slab(edges(e - THREE.lead)[0], edges(e + THREE.lead)[1])
  ctx.fill()

  // the team's panel
  const [trail, lead] = edges(e)
  slab(trail, lead)
  ctx.clip()
  const g = ctx.createLinearGradient(x, y, x + w, y + h)
  g.addColorStop(0, teamColor(b, side))
  g.addColorStop(1, shades(b, side).deep)
  ctx.fillStyle = g
  ctx.fillRect(x, y, w, h)
  // fine diagonal lines, for texture
  ctx.strokeStyle = 'rgba(255,255,255,.07)'
  ctx.lineWidth = 3
  ctx.beginPath()
  for (let d = -h; d < w + 12; d += 12) {
    ctx.moveTo(x + d, y + h)
    ctx.lineTo(x + d + h, y)
  }
  ctx.stroke()

  // 3 · 3 · 3: one at a time across the panel, each fading in as the one before fades out
  const p = (e - THREE.run) / THREE.runFor
  if (p >= 0 && p < 1) {
    const size = Math.min(h * 0.72, w * 0.45)
    const pitch = size * 0.95
    const steps = Math.ceil((w + pitch) / pitch) + 1
    const k = p * steps
    const step = Math.floor(k)
    const f = k - step // how far into this step
    ctx.fillStyle = '#fff'
    ctx.font = `${size}px ${DISPLAY}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowColor = 'rgba(0,0,0,.3)'
    ctx.shadowOffsetY = size * 0.05
    const three = (i: number, alpha: number) => {
      if (alpha <= 0) return
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.translate(X(-pitch / 2 + i * pitch), y + h / 2 + size * 0.04)
      // leaning with the panel's edges
      ctx.transform(1, 0, -0.2, 1, 0, 0)
      ctx.fillText('3', 0, 0)
      ctx.restore()
    }
    three(step - 1, 0.5 * (1 - clamp01(f / 0.4))) // the last one, going
    three(step, clamp01(f / 0.25)) // this one, coming
  }
  ctx.restore()
}

/** ease out with a small overshoot: the reel lands a touch past and settles back */
const landing = (p: number) => {
  const s = 1.25
  const q = p - 1
  return 1 + (s + 1) * q * q * q + s * q * q
}

/**
 * A score, centred on (cx, cy), rolling if it just changed. `clip` traces the score's box (the
 * reel's window), `reel` is how far a digit travels to leave it, `font` the font for a number.
 */
function drawScore(ctx: CanvasRenderingContext2D, b: Bug, side: Side, t: number, cx: number, cy: number,
  reel: number, font: (n: string) => string, clip: () => void) {
  const now = String(b.score[side])
  const r = rolls[side]
  const p = r && r.to === b.score[side] ? (t - r.at) / ROLL_MS : 1
  if (!r || p >= 1 || p < 0) {
    // waiting to roll (behind a three's panel): still the score from before
    const show = r && p < 0 ? String(r.from) : now
    ctx.font = font(show)
    mono(ctx, show, cx, cy)
    return
  }
  const was = String(r.from)
  // up: the new number comes down from above; down: up from below
  const dir = r.to > r.from ? 1 : -1
  ctx.save()
  clip()
  ctx.clip()
  const roll = (text: string, e: number, x: number, enter: boolean) =>
    mono(ctx, text, x, cy + (enter ? -dir * reel * (1 - e) : dir * reel * e))
  if (was.length === now.length) {
    // one reel per digit: only the digits that change turn
    ctx.font = font(now)
    const cell = ctx.measureText('0').width
    const x0 = cx - (cell * now.length) / 2 + cell / 2
    const moving = [...now].map((c, i) => c !== was[i])
    const span = 1 - ROLL_STAGGER * (moving.filter(Boolean).length - 1)
    let k = 0
    ;[...now].forEach((c, i) => {
      const x = x0 + i * cell
      if (!moving[i]) return mono(ctx, c, x, cy)
      const e = landing(Math.min(1, Math.max(0, (p - ROLL_STAGGER * k++) / span)))
      roll(was[i], e, x, false)
      roll(c, e, x, true)
    })
  } else {
    // 9 → 10, 100 → 99: the whole number turns as one
    const e = landing(p)
    ctx.font = font(was)
    roll(was, e, cx, false)
    ctx.font = font(now)
    roll(now, e, cx, true)
  }
  ctx.restore()
}

/** A team name standing up beside its score: Latin turned sideways, Chinese stacked upright (both in Dela Gothic). */
function sideLabel(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, up: boolean, color: string) {
  const room = 96
  ctx.save()
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (CJK.test(text)) {
    const chars = [...text].slice(0, TEAM_MAX)
    const size = Math.min(20, room / chars.length)
    ctx.font = `${size}px ${DISPLAY}`
    chars.forEach((c, i) => ctx.fillText(c, cx, cy + (i - (chars.length - 1) / 2) * size))
  } else {
    ctx.font = `20px ${DISPLAY}`
    ctx.letterSpacing = '1px'
    const tw = ctx.measureText(text).width
    ctx.translate(cx, cy)
    ctx.rotate(up ? -Math.PI / 2 : Math.PI / 2)
    if (tw > room) ctx.scale(room / tw, room / tw)
    ctx.fillText(text, 0, 1)
  }
  ctx.restore()
}

function drawBug(ctx: CanvasRenderingContext2D, b: Bug, t: number, box: Box) {
  if (b.style === 'bar') drawBar(ctx, b, t, box)
  else if (b.style === 'stack') drawStack(ctx, b, t, box)
  else drawClassic(ctx, b, t, box)
}

/** the white card (the design's own scorebug) */
function drawClassic(ctx: CanvasRenderingContext2D, b: Bug, t: number, box: Box) {
  const left = clockLeft(b, t)
  const shot = shotLeft(b, left)
  const c = centre(b, shot !== null)
  const strip = hasStrip(b)
  ctx.save()
  ctx.translate(box.x, box.y)
  ctx.scale(box.k, box.k)

  // the white card and the strip under it
  ctx.shadowColor = 'rgba(0,0,0,.3)'
  ctx.shadowBlur = 14 * box.k
  ctx.shadowOffsetY = 3 * box.k
  ctx.fillStyle = '#fff'
  rr(ctx, 0, 0, BW, 112, 9)
  ctx.fill()
  if (strip) {
    rr(ctx, 0, 117, BW, 34, 6)
    ctx.fill()
  }
  ctx.shadowColor = 'transparent'

  sideLabel(ctx, (b.away.trim() || 'AWAY').toUpperCase(), 21, 56, true, b.colors.away)
  sideLabel(ctx, (b.home.trim() || 'HOME').toUpperCase(), BW - 21, 56, false, b.colors.home)

  // the two score pills, running in under the centre box
  const away = shades(b, 'away').pill
  const home = shades(b, 'home').pill
  let g = ctx.createLinearGradient(42, 0, 205, 0)
  g.addColorStop(0, away[0])
  g.addColorStop(1, away[1])
  ctx.fillStyle = g
  rr(ctx, 42, 11, 170, 90, [45, 0, 0, 45])
  ctx.fill()
  g = ctx.createLinearGradient(327, 0, 490, 0)
  g.addColorStop(0, home[1])
  g.addColorStop(1, home[0])
  ctx.fillStyle = g
  rr(ctx, 320, 11, 170, 90, [0, 45, 45, 0])
  ctx.fill()

  ctx.fillStyle = '#fff'
  for (const [side, cx] of [['away', 120], ['home', 413]] as const) {
    // the reel's window is the score's own pill
    const clip = side === 'away' ? () => rr(ctx, 42, 11, 170, 90, [45, 0, 0, 45]) : () => rr(ctx, 320, 11, 170, 90, [0, 45, 45, 0])
    drawScore(ctx, b, side, t, cx, 56, 72, (n) => `${n.length > 2 ? 40 : 48}px ${DISPLAY}`, clip)
  }
  // a three's panel over the team's half of the card (under the centre box)
  ctx.save()
  rr(ctx, 0, 0, BW, 112, 9)
  ctx.clip()
  // (the text centred on the part the centre box leaves showing)
  drawThree(ctx, b, 'away', t, 0, 0, 212, 112, true)
  drawThree(ctx, b, 'home', t, 320, 0, 212, 112, false)
  ctx.restore()

  // centre: clock, period, shot clock (whichever are on)
  ctx.shadowColor = 'rgba(0,0,0,.28)'
  ctx.shadowBlur = 10 * box.k
  ctx.shadowOffsetY = 2 * box.k
  ctx.fillStyle = '#fff'
  rr(ctx, 195, 0, 142, 115, [9, 9, 8, 8])
  ctx.fill()
  ctx.shadowColor = 'transparent'

  if (c.clock) {
    ctx.fillStyle = left === 0 ? RED : INK
    ctx.font = `${tenths(left) ? 32 : 28}px ${DISPLAY}`
    mono(ctx, formatClock(left), 266, 44)
  }
  if (c.period) {
    const [w, h, size] = c.big ? (c.shot ? [54, 26, 15] : [72, 34, 20]) : [48, 20, 12]
    ctx.fillStyle = RED
    rr(ctx, c.periodX - w / 2, c.y - h / 2, w, h, 3)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = `${size}px ${DISPLAY}`
    ctx.letterSpacing = '0.5px'
    mono(ctx, periodName(b.period, b.periods), c.periodX, c.y)
    ctx.letterSpacing = '0px'
  }
  if (shot !== null) {
    ctx.fillStyle = shot <= 5000 ? RED : INK
    ctx.font = `${c.big ? (c.period ? 26 : 34) : 18}px ${DISPLAY}`
    mono(ctx, tenths(shot) ?? String(Math.ceil(shot / 1000)), c.shotX, c.y)
  }
  if (!c.clock && !c.period && !c.shot) {
    ctx.fillStyle = INK
    ctx.font = `24px ${DISPLAY}`
    ctx.letterSpacing = '2px'
    mono(ctx, 'VS', 266, 57)
    ctx.letterSpacing = '0px'
  }

  // timeouts left: one fixed-length track split into as many bars as there are timeouts,
  // filled from the outside in; used ones turn to outlines
  if (b.show.timeouts) {
    ctx.lineWidth = 1.3
    ctx.fillStyle = ctx.strokeStyle = INK
    const n = Math.min(b.timeouts, 5)
    const bw = (TO_TRACK - (n - 1) * TO_GAP) / n
    for (const side of ['away', 'home'] as const) {
      const remaining = n - b.used[side]
      for (let i = 0; i < n; i++) {
        const x = side === 'away' ? 10 + i * (bw + TO_GAP) : BW - 10 - bw - i * (bw + TO_GAP)
        rr(ctx, x, 123, bw, 5, 2.5)
        if (i < remaining) ctx.fill()
        else ctx.stroke()
      }
    }
  }

  if (b.show.game) {
    ctx.fillStyle = INK
    const name = (b.game.trim() || 'HOOPERALLY.').toUpperCase()
    ctx.font = `13px ${DISPLAY}`
    ctx.letterSpacing = '1.5px'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const tw = ctx.measureText(name).width
    ctx.translate(266, 139)
    if (tw > 250) ctx.scale(250 / tw, 1)
    ctx.fillText(name, 0, 0)
  }
  ctx.restore()
}

/* ---------- shared bits for the bar and the block ---------- */

const SHOT_INK = '#f5c242'
const SHOT_LOW = '#ff5b4f'
const DARK = '#1b1b1b'

/** One line of text at (x, y), squeezed sideways if it is wider than `max`. */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, align: CanvasTextAlign = 'center') {
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  const tw = ctx.measureText(text).width
  ctx.save()
  ctx.translate(x, y)
  if (tw > max) ctx.scale(max / tw, 1)
  ctx.fillText(text, 0, 1)
  ctx.restore()
}

const teamText = (b: Bug, side: Side) =>
  b.timeoutBy === side ? 'TIMEOUT' : (b[side].trim() || (side === 'away' ? 'AWAY' : 'HOME')).toUpperCase()
const teamColor = (b: Bug, side: Side) => b.colors[side]

/** A fixed-length track split into one bar per timeout: left ones `on`, used ones `off`. */
function timeoutBars(ctx: CanvasRenderingContext2D, b: Bug, side: Side, x: number, y: number, track: number, h: number, on: string, off: string, fromRight = false) {
  const n = Math.min(b.timeouts, 5)
  if (!n) return
  const gap = 5
  const bw = (track - (n - 1) * gap) / n
  const remaining = n - b.used[side]
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i < remaining ? on : off
    rr(ctx, fromRight ? x + track - bw - i * (bw + gap) : x + i * (bw + gap), y, bw, h, h / 2)
    ctx.fill()
  }
}

/* ---------- 橫條: a flat broadcast bar ---------- */

/*
 * [H.][ AWAY  | 00 ][ HOME  | 00 ] 1ST (12:00) 24
 * [  ][ ▬▬ ▬▬      ][ ▬▬ ▬▬      ]  GAME NAME
 * The right-hand part holds whichever of period, clock and shot clock are on; the lower row is there
 * when timeouts or the game name are.
 */
// the score box has room for three digits; team names are at most TEAM_MAX characters anyway
const BAR = { brand: 66, team: 140, score: 78, top: 46, low: 24 }
const BAR_TEAMS = BAR.brand + (BAR.team + BAR.score) * 2 + 2
const BAR_PARTS = { period: 52, clock: 106, shot: 44 }
/** room before the first part and after the last, and between parts */
const BAR_PAD = 16
const BAR_GAP = 10
/** the bar with everything on (it sets the scale, so turning parts off makes it shorter, not bigger) */
const BAR_FULL = BAR_TEAMS + BAR_PAD * 2 + BAR_PARTS.period + BAR_PARTS.clock + BAR_PARTS.shot + BAR_GAP * 2
/** how much of the frame's width the full bar takes: as tall as it always was, only longer */
const BAR_SHARE = 0.42 * (BAR_FULL / 618)
const barTeamX = (side: Side) => (side === 'away' ? BAR.brand : BAR.brand + BAR.team + BAR.score + 2)

function barLayout(b: Bug) {
  const parts: ('period' | 'clock' | 'shot')[] = []
  if (b.show.period) parts.push('period')
  if (b.show.clock) parts.push('clock')
  if (shotOn(b)) parts.push('shot')
  const strip = hasStrip(b)
  const pos: Partial<Record<'period' | 'clock' | 'shot', { x: number; w: number }>> = {}
  let x = BAR_TEAMS + BAR_PAD
  for (const p of parts) {
    pos[p] = { x, w: BAR_PARTS[p] }
    x += BAR_PARTS[p] + BAR_GAP
  }
  const right = parts.length ? x - BAR_GAP + BAR_PAD - BAR_TEAMS : strip && b.show.game ? 190 : 0
  return { w: BAR_TEAMS + right, h: strip ? BAR.top + BAR.low : BAR.top, right, pos, strip }
}

function barHits(b: Bug): Hits {
  const L = barLayout(b)
  const r = (x: number, y: number, w: number, h: number): Rect => ({ left: x / L.w, top: y / L.h, width: w / L.w, height: h / L.h })
  const part = (p: 'period' | 'clock' | 'shot') => {
    const at = L.pos[p]
    return at ? r(at.x - 3, 0, at.w + 6, BAR.top) : null
  }
  const to = (side: Side) => (b.show.timeouts ? r(barTeamX(side), BAR.top, BAR.team + BAR.score, BAR.low) : null)
  return {
    away: r(barTeamX('away'), 0, BAR.team + BAR.score, BAR.top),
    home: r(barTeamX('home'), 0, BAR.team + BAR.score, BAR.top),
    clock: part('clock'),
    period: part('period'),
    shot: part('shot'),
    awayTO: to('away'),
    homeTO: to('home'),
    game: r(0, 0, BAR.brand, L.h),
  }
}

function drawBar(ctx: CanvasRenderingContext2D, b: Bug, t: number, box: Box) {
  const left = clockLeft(b, t)
  const shot = shotLeft(b, left)
  const L = barLayout(b)
  ctx.save()
  ctx.translate(box.x, box.y)
  ctx.scale(box.k, box.k)

  ctx.shadowColor = 'rgba(0,0,0,.35)'
  ctx.shadowBlur = 12 * box.k
  ctx.shadowOffsetY = 3 * box.k
  ctx.fillStyle = DARK
  ctx.fillRect(0, 0, L.w, L.h)
  ctx.shadowColor = 'transparent'
  if (L.strip) {
    ctx.fillStyle = '#111'
    ctx.fillRect(BAR.brand, BAR.top, L.w - BAR.brand, BAR.low)
  }

  // the brand cell, full height
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, BAR.brand, L.h)
  ctx.fillStyle = '#fff'
  ctx.font = `26px ${DISPLAY}`
  fitText(ctx, 'H.', BAR.brand / 2, L.h / 2, BAR.brand - 12)

  for (const side of ['away', 'home'] as const) {
    const x = barTeamX(side)
    ctx.fillStyle = teamColor(b, side)
    ctx.fillRect(x, 0, BAR.team, BAR.top)
    ctx.fillStyle = '#fff'
    ctx.font = `20px ${DISPLAY}`
    ctx.letterSpacing = '1px'
    fitText(ctx, teamText(b, side), x + BAR.team / 2, BAR.top / 2, BAR.team - 16)
    ctx.letterSpacing = '0px'

    ctx.fillStyle = '#fff'
    ctx.fillRect(x + BAR.team, 0, BAR.score, BAR.top)
    ctx.fillStyle = INK
    drawScore(ctx, b, side, t, x + BAR.team + BAR.score / 2, BAR.top / 2, BAR.top, (n) => `${n.length > 2 ? 21 : 28}px ${DISPLAY}`,
      () => rr(ctx, x + BAR.team, 0, BAR.score, BAR.top, 0))

    if (b.show.timeouts) timeoutBars(ctx, b, side, x + 14, BAR.top + 10, BAR.team + BAR.score - 28, 4, '#fff', '#444')
    drawThree(ctx, b, side, t, x, 0, BAR.team + BAR.score, BAR.top)
  }

  const p = L.pos
  if (p.period) {
    const name = periodName(b.period, b.periods)
    const cx = p.period.x + p.period.w / 2
    ctx.fillStyle = '#fff'
    ctx.textBaseline = 'middle'
    if (name === 'OT') {
      ctx.font = `17px ${DISPLAY}`
      fitText(ctx, 'OT', cx, BAR.top / 2, p.period.w)
    } else {
      // "1" with a small raised "ST"
      ctx.font = `20px ${DISPLAY}`
      const nw = ctx.measureText(name[0]).width
      ctx.font = `10px ${DISPLAY}`
      const sw = ctx.measureText(name.slice(1)).width
      const x0 = cx - (nw + sw + 1) / 2
      ctx.textAlign = 'left'
      ctx.fillText(name.slice(1), x0 + nw + 1, BAR.top / 2 - 6)
      ctx.font = `20px ${DISPLAY}`
      ctx.fillText(name[0], x0, BAR.top / 2 + 1)
    }
  }
  if (p.clock) {
    ctx.fillStyle = '#fff'
    rr(ctx, p.clock.x, 8, p.clock.w, BAR.top - 16, (BAR.top - 16) / 2)
    ctx.fill()
    ctx.fillStyle = left === 0 ? RED : INK
    ctx.font = `${tenths(left) ? 20 : 19}px ${DISPLAY}`
    mono(ctx, formatClock(left), p.clock.x + p.clock.w / 2, BAR.top / 2)
  }
  if (p.shot && shot !== null) {
    ctx.fillStyle = shot <= 5000 ? SHOT_LOW : SHOT_INK
    ctx.font = `18px ${DISPLAY}`
    mono(ctx, tenths(shot) ?? String(Math.ceil(shot / 1000)), p.shot.x + p.shot.w / 2, BAR.top / 2)
  }

  if (b.show.game && L.strip) {
    // beside the timeouts on the right, or along the whole row when there are none
    const [x, w] = b.show.timeouts ? [BAR_TEAMS, L.right] : [BAR.brand, L.w - BAR.brand]
    if (w > 0) {
      ctx.fillStyle = '#fff'
      ctx.font = `12px ${DISPLAY}`
      ctx.letterSpacing = '1.5px'
      fitText(ctx, (b.game.trim() || 'HOOPERALLY.').toUpperCase(), x + w / 2, BAR.top + BAR.low / 2, w - 16)
      ctx.letterSpacing = '0px'
    }
  }
  ctx.restore()
}

/* ---------- 直排: a small block in the corner ---------- */

/*
 * GAME NAME                (dark, when on)
 * ▌AWAY        ▬▬ ▬▬  | 00 |
 * ▌HOME        ▬▬ ▬▬  | 00 |
 * [1ST]   12:00    24     (dark, when any is on)
 */
const ST = { w: 250, head: 24, row: 46, foot: 30, score: 70 }

function stackLayout(b: Bug) {
  const head = b.show.game ? ST.head : 0
  const foot = b.show.clock || b.show.period || shotOn(b) ? ST.foot : 0
  return { w: ST.w, h: head + ST.row * 2 + foot, head, foot }
}

function stackHits(b: Bug): Hits {
  const L = stackLayout(b)
  const r = (x: number, y: number, w: number, h: number): Rect => ({ left: x / L.w, top: y / L.h, width: w / L.w, height: h / L.h })
  const rowY = (side: Side) => L.head + (side === 'away' ? 0 : ST.row)
  const fy = L.head + ST.row * 2
  const { clock, period } = b.show
  const shot = shotOn(b)
  // the foot split among what it shows
  const periodEnd = clock ? 70 : shot ? 125 : ST.w
  const shotStart = clock ? 180 : period ? 125 : 0
  return {
    away: r(0, rowY('away'), ST.w, ST.row),
    home: r(0, rowY('home'), ST.w, ST.row),
    clock: clock ? r(period ? 70 : 0, fy, (shot ? 180 : ST.w) - (period ? 70 : 0), ST.foot) : null,
    period: period ? r(0, fy, periodEnd, ST.foot) : null,
    shot: shot ? r(shotStart, fy, ST.w - shotStart, ST.foot) : null,
    // the lower left of each row, where its timeout bars are (laid over the row's score button)
    awayTO: b.show.timeouts ? r(0, rowY('away') + 24, 120, ST.row - 24) : null,
    homeTO: b.show.timeouts ? r(0, rowY('home') + 24, 120, ST.row - 24) : null,
    game: L.head ? r(0, 0, ST.w, L.head) : null,
  }
}

function drawStack(ctx: CanvasRenderingContext2D, b: Bug, t: number, box: Box) {
  const left = clockLeft(b, t)
  const shot = shotLeft(b, left)
  const L = stackLayout(b)
  ctx.save()
  ctx.translate(box.x, box.y)
  ctx.scale(box.k, box.k)

  ctx.shadowColor = 'rgba(0,0,0,.35)'
  ctx.shadowBlur = 12 * box.k
  ctx.shadowOffsetY = 3 * box.k
  ctx.fillStyle = '#fff'
  rr(ctx, 0, 0, L.w, L.h, 6)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.clip()

  if (L.head) {
    ctx.fillStyle = DARK
    ctx.fillRect(0, 0, L.w, L.head)
    ctx.fillStyle = '#fff'
    ctx.font = `11px ${DISPLAY}`
    ctx.letterSpacing = '1.5px'
    fitText(ctx, (b.game.trim() || 'HOOPERALLY.').toUpperCase(), 12, L.head / 2, L.w - 24, 'left')
    ctx.letterSpacing = '0px'
  }

  for (const side of ['away', 'home'] as const) {
    const y = L.head + (side === 'away' ? 0 : ST.row)
    ctx.fillStyle = teamColor(b, side)
    ctx.fillRect(0, y, 6, ST.row)
    ctx.fillStyle = b.timeoutBy === side ? teamColor(b, side) : INK
    ctx.font = `19px ${DISPLAY}`
    ctx.letterSpacing = '0.5px'
    fitText(ctx, teamText(b, side), 18, y + (b.show.timeouts ? 19 : ST.row / 2), ST.w - ST.score - 30, 'left')
    ctx.letterSpacing = '0px'
    if (b.show.timeouts) timeoutBars(ctx, b, side, 18, y + 33, 72, 4, teamColor(b, side), '#d6d6d6')

    ctx.fillStyle = INK
    ctx.fillRect(ST.w - ST.score, y, ST.score, ST.row)
    ctx.fillStyle = '#fff'
    drawScore(ctx, b, side, t, ST.w - ST.score / 2, y + ST.row / 2, ST.row, (n) => `${n.length > 2 ? 20 : 26}px ${DISPLAY}`,
      () => rr(ctx, ST.w - ST.score, y, ST.score, ST.row, 0))
  }
  ctx.fillStyle = '#e2e2e2'
  ctx.fillRect(6, L.head + ST.row - 0.5, ST.w - ST.score - 6, 1)
  ctx.fillStyle = '#3a3a3a'
  ctx.fillRect(ST.w - ST.score, L.head + ST.row - 0.5, ST.score, 1)
  drawThree(ctx, b, 'away', t, 0, L.head, ST.w, ST.row)
  drawThree(ctx, b, 'home', t, 0, L.head + ST.row, ST.w, ST.row)

  if (L.foot) {
    const fy = L.head + ST.row * 2
    const cy = fy + ST.foot / 2
    ctx.fillStyle = DARK
    ctx.fillRect(0, fy, L.w, ST.foot)
    if (b.show.period) {
      ctx.fillStyle = RED
      rr(ctx, 10, cy - 10, 46, 20, 3)
      ctx.fill()
      ctx.fillStyle = '#fff'
      ctx.font = `12px ${DISPLAY}`
      ctx.letterSpacing = '0.5px'
      mono(ctx, periodName(b.period, b.periods), 33, cy)
      ctx.letterSpacing = '0px'
    }
    if (b.show.clock) {
      ctx.fillStyle = left === 0 ? SHOT_LOW : '#fff'
      ctx.font = `18px ${DISPLAY}`
      // the middle of the room the period and shot clock leave it
      const from = b.show.period ? 70 : 0
      const to = shot !== null ? 180 : ST.w
      mono(ctx, formatClock(left), (from + to) / 2, cy)
    }
    if (shot !== null) {
      ctx.fillStyle = shot <= 5000 ? SHOT_LOW : SHOT_INK
      ctx.font = `16px ${DISPLAY}`
      mono(ctx, tenths(shot) ?? String(Math.ceil(shot / 1000)), 220, cy)
    }
  }
  ctx.restore()
}
