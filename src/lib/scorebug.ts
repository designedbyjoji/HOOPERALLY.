/**
 * 賽事錄影 SCOREBUG: the game's state (names, format, score, clocks, timeouts) and the drawing of one
 * video frame — the camera picture, the HOOPERALLY. × joji mark top right and the scorebug at the
 * bottom. The page shows that same canvas and records it, so what is on screen is what is in the video.
 *
 * The scorebug is laid out in "bug units" (532 × 151, the design's pixels) and scaled to the frame.
 */
import { formatClock, tenths } from './gameClock'

export type Side = 'away' | 'home'
export type Periods = 1 | 2 | 4

export interface Bug {
  game: string
  away: string
  home: string
  /** timeouts each team has */
  timeouts: number
  periods: Periods
  /** one period, in minutes */
  minutes: number
  /** shot clock in seconds; 0 = not used */
  shot: number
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
}

const KEY = 'hooperally.gamecam'
const OT_MINUTES = 5

/** longest team name, in characters (Chinese ones stack upright beside the score) */
export const TEAM_MAX = 5

export const DEFAULT_BUG: Bug = {
  game: '',
  away: '',
  home: '',
  timeouts: 2,
  periods: 4,
  minutes: 12,
  shot: 24,
  score: { away: 0, home: 0 },
  used: { away: 0, home: 0 },
  period: 0,
  left: 12 * 60_000,
  endAt: null,
  shotAnchor: 12 * 60_000,
}

export function loadBug(): Bug {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Bug> | null
    if (!raw) return DEFAULT_BUG
    const b = { ...DEFAULT_BUG, ...raw }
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
/** null when the shot clock is off */
export const shotLeft = (b: Bug, left: number) => (b.shot ? Math.max(0, b.shot * 1000 - (b.shotAnchor - left)) : null)
/** game-clock ms-left at which the shot clock runs out (≤ 0: not before the period ends) */
export const shotEnd = (b: Bug) => b.shotAnchor - b.shot * 1000

export function toggleClock(b: Bug, t: number): Bug {
  if (b.endAt !== null) return { ...b, left: clockLeft(b, t), endAt: null }
  if (b.left <= 0) return b
  // a shot clock that ran out starts full again
  const out = b.shot && (shotLeft(b, b.left) ?? 1) <= 0
  return { ...b, endAt: t + b.left, shotAnchor: out ? b.left : b.shotAnchor }
}
export const pause = (b: Bug, t: number): Bug => (b.endAt !== null ? { ...b, left: clockLeft(b, t), endAt: null } : b)
export const resetShot = (b: Bug, t: number): Bug => ({ ...b, shotAnchor: clockLeft(b, t) })
/** to the start of `period`, clock stopped and full */
export function toPeriod(b: Bug, period: number): Bug {
  const ms = periodMs(b, period)
  return { ...b, period, left: ms, endAt: null, shotAnchor: ms }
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
const DISPLAY = '"Dela Gothic One", "Chiron Hei HK", sans-serif'

/** Where the scorebug sits in the frame: centred, near the bottom. */
export function bugBox(w = FRAME.w, h = FRAME.h) {
  const k = (w * 0.345) / BW
  return { x: (w - BW * k) / 2, y: h - h * 0.055 - BH * k, k, w: BW * k, h: BH * k }
}

/** The scorebug's tap targets, in fractions of the scorebug (for the buttons laid over the canvas). */
export function bugHits(shotOn: boolean) {
  const r = (x: number, y: number, w: number, h: number) => ({ left: x / BW, top: y / BH, width: w / BW, height: h / BH })
  return {
    away: r(0, 0, 195, 112),
    home: r(337, 0, 195, 112),
    clock: r(195, 0, 142, 74),
    period: shotOn ? r(195, 74, 76, 40) : r(195, 74, 142, 40),
    shot: shotOn ? r(271, 74, 66, 40) : null,
    awayTO: r(0, 114, 136, 37),
    homeTO: r(396, 114, 136, 37),
    game: r(136, 114, 260, 37),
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

function overlay(brand: Brand | null, b: Bug, t: number): HTMLCanvasElement {
  const left = clockLeft(b, t)
  const shot = shotLeft(b, left)
  const key = [
    fontGen,
    brand?.wordmark.complete, brand?.credit.complete,
    b.game, b.away, b.home, b.score.away, b.score.home,
    formatClock(left), left === 0, b.period, b.periods,
    shot === null ? '-' : (tenths(shot) ?? Math.ceil(shot / 1000)), shot !== null && shot <= 5000,
    b.timeouts, b.used.away, b.used.home,
  ].join('|')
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
    drawBug(ctx, b, t)
  }
  return layer
}

/** HOOPERALLY. | joji, top right (positions from the design, 1544 px wide). */
function drawBrand(ctx: CanvasRenderingContext2D, { wordmark, credit }: Brand) {
  const k = FRAME.w / 1544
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
    const cw = 130 * k
    const ch = (cw * 66) / 213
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
  const m = ctx.measureText('0')
  const cell = m.width
  const widths = [...text].map((c) => (/\d/.test(c) ? cell : ctx.measureText(c).width))
  let x = cx - widths.reduce((a, v) => a + v, 0) / 2
  const y = cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ;[...text].forEach((c, i) => {
    ctx.fillText(c, x + widths[i] / 2, y)
    x += widths[i]
  })
}

const CJK = /[⺀-鿿豈-﫿＀-￯]/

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

function drawBug(ctx: CanvasRenderingContext2D, b: Bug, t: number) {
  const box = bugBox()
  const left = clockLeft(b, t)
  const shot = shotLeft(b, left)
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
  rr(ctx, 0, 117, BW, 34, 6)
  ctx.fill()
  ctx.shadowColor = 'transparent'

  sideLabel(ctx, (b.away.trim() || 'AWAY').toUpperCase(), 21, 56, true, BLUE)
  sideLabel(ctx, (b.home.trim() || 'HOME').toUpperCase(), BW - 21, 56, false, RED)

  // the two score pills, running in under the centre box
  let g = ctx.createLinearGradient(42, 0, 205, 0)
  g.addColorStop(0, '#3e86e0')
  g.addColorStop(1, '#55699c')
  ctx.fillStyle = g
  rr(ctx, 42, 11, 170, 90, [45, 0, 0, 45])
  ctx.fill()
  g = ctx.createLinearGradient(327, 0, 490, 0)
  g.addColorStop(0, '#87516a')
  g.addColorStop(1, '#c2413a')
  ctx.fillStyle = g
  rr(ctx, 320, 11, 170, 90, [0, 45, 45, 0])
  ctx.fill()

  ctx.fillStyle = '#fff'
  for (const [side, cx] of [['away', 120], ['home', 413]] as const) {
    const n = String(b.score[side])
    ctx.font = `${n.length > 2 ? 40 : 48}px ${DISPLAY}`
    mono(ctx, n, cx, 56)
  }

  // centre: clock, period, shot clock
  ctx.shadowColor = 'rgba(0,0,0,.28)'
  ctx.shadowBlur = 10 * box.k
  ctx.shadowOffsetY = 2 * box.k
  ctx.fillStyle = '#fff'
  rr(ctx, 195, 0, 142, 115, [9, 9, 8, 8])
  ctx.fill()
  ctx.shadowColor = 'transparent'

  ctx.fillStyle = left === 0 ? RED : INK
  ctx.font = `${tenths(left) ? 32 : 28}px ${DISPLAY}`
  mono(ctx, formatClock(left), 266, 44)

  const pcx = shot === null ? 266 : 238
  ctx.fillStyle = RED
  rr(ctx, pcx - 24, 82, 48, 20, 3)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.font = `12px ${DISPLAY}`
  ctx.letterSpacing = '0.5px'
  mono(ctx, periodName(b.period, b.periods), pcx, 92)
  ctx.letterSpacing = '0px'
  if (shot !== null) {
    ctx.fillStyle = shot <= 5000 ? RED : INK
    ctx.font = `18px ${DISPLAY}`
    mono(ctx, tenths(shot) ?? String(Math.ceil(shot / 1000)), 303, 92)
  }

  // timeouts left: one fixed-length track split into as many bars as there are timeouts,
  // filled from the outside in; used ones turn to outlines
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

  const name = (b.game.trim() || 'HOOPERALLY.').toUpperCase()
  ctx.font = `13px ${DISPLAY}`
  ctx.letterSpacing = '1.5px'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const tw = ctx.measureText(name).width
  ctx.translate(266, 139)
  if (tw > 250) ctx.scale(250 / tw, 1)
  ctx.fillText(name, 0, 0)
  ctx.restore()
}
