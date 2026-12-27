/**
 * 賽事錄影's 匯入: a game video from the phone's library, watched again in the app to mark 精華 and,
 * if wanted, to score it after the fact. Each tap on the scorebug is kept with the moment of the video
 * it was made at, so the scorebug is worked out again for any moment: playing, stopped or jumped back
 * to fix a basket that was missed (the taps after it still add up from the new score).
 * The whole edit is kept on the phone (localStorage), so leaving it and coming back carries on.
 */
import { DEFAULT_BUG, bugBox, clockLeft, loadBug, overlayKey, paintOverlay, pause, resetShot, setScoreMotion, teamColorOr, toPeriod, toggleClock } from './scorebug'
import type { Brand, Bug, Side } from './scorebug'
import { HIGHLIGHT_AFTER, HIGHLIGHT_BEFORE } from './gameClip'
import type { BugFrame, Picked } from './gameClip'
import wordmarkSvg from '../assets/HOOPERALLY..svg'
import dbjSvg from '../assets/DBJ.svg'

/** a tap on the scorebug, at `t` seconds into the video */
export type Tap = { id: number; t: number } & (
  | { k: 'score'; side: Side; d: number }
  | { k: 'clock' }
  | { k: 'clockReset' }
  | { k: 'period'; to: number }
  | { k: 'shot' }
  | { k: 'timeout'; side: Side; d: 1 | -1 }
)
/** a Tap without its id and time, as it's made */
export type TapKind = Tap extends infer T ? (T extends Tap ? Omit<T, 'id' | 't'> : never) : never

/** a 精華: seconds into the video */
export interface Range {
  start: number
  end: number
}

export interface EditProject {
  video: Picked
  /** the scorebug's own settings (names, look, format): its score and clocks come from `taps` */
  bug: Bug
  /** whether the 精華 get the scorebug (and the brand mark) */
  bugOn: boolean
  taps: Tap[]
  highlights: Range[]
}

/** 精華 lengths, in seconds */
export const RANGE_MIN = 2
export const RANGE_MAX = 60

const KEY = 'hooperally.gamecam.edit'

export function loadProject(): EditProject | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as EditProject | null
    if (!p?.video?.path) return null
    const colors = { away: teamColorOr(p.bug?.colors?.away, 'away'), home: teamColorOr(p.bug?.colors?.home, 'home') }
    return { ...p, bug: { ...DEFAULT_BUG, ...p.bug, show: { ...DEFAULT_BUG.show, ...p.bug?.show }, colors }, taps: p.taps ?? [], highlights: p.highlights ?? [] }
  } catch {
    return null
  }
}

export const saveProject = (p: EditProject) => localStorage.setItem(KEY, JSON.stringify(p))
export const dropProject = () => localStorage.removeItem(KEY)

/**
 * A new edit for a picked video. The scorebug as the last video had it (names, colours, look, format,
 * on or off), with no score; the first time, as the camera's was last set up, off until wanted.
 */
export function newProject(video: Picked, last?: EditProject | null): EditProject {
  return { video, bug: cleanBug(last?.bug ?? loadBug()), bugOn: last?.bugOn ?? false, taps: [], highlights: [] }
}

/** The settings alone: no score, no timeouts used, the first period with its clock full and stopped. */
export function cleanBug(b: Bug): Bug {
  return toPeriod({ ...b, score: { away: 0, home: 0 }, used: { away: 0, home: 0 }, timeoutBy: null }, 0)
}

export type Motion = Partial<Record<Side, { from: number; to: number; at: number }>>

/** Taps in the order they happened (two at the same moment: in the order they were made). */
const ordered = (taps: Tap[]) => [...taps].sort((a, b) => a.t - b.t || a.id - b.id)

/**
 * The scorebug at `t` seconds into the video, with each team's last score change up to then (for
 * the roll and the three). Its clock runs on the video's time in ms: draw it at t × 1000.
 */
export function bugAt(p: EditProject, t: number): { b: Bug; motion: Motion } {
  let b = cleanBug(p.bug)
  const motion: Motion = {}
  for (const tap of ordered(p.taps)) {
    if (tap.t > t + 1e-6) break
    const now = tap.t * 1000
    switch (tap.k) {
      case 'score': {
        const from = b.score[tap.side]
        const to = Math.max(0, from + tap.d)
        if (to !== from) motion[tap.side] = { from, to, at: now }
        b = { ...b, score: { ...b.score, [tap.side]: to }, timeoutBy: null }
        break
      }
      case 'clock':
        if (b.endAt !== null || b.left > 0) b = toggleClock(b, now)
        break
      case 'clockReset':
        b = toPeriod(b, b.period)
        break
      case 'period':
        b = toPeriod(b, Math.min(tap.to, b.periods))
        break
      case 'shot':
        b = resetShot(b, now)
        break
      case 'timeout': {
        const used = Math.min(b.timeouts, Math.max(0, b.used[tap.side] + tap.d))
        b = { ...pause(b, now), used: { ...b.used, [tap.side]: used }, timeoutBy: tap.d === 1 ? tap.side : b.timeoutBy === tap.side ? null : b.timeoutBy }
        break
      }
    }
  }
  // a clock running out stops at 0 (clockLeft keeps it there)
  if (b.endAt !== null && clockLeft(b, t * 1000) <= 0) b = { ...b, left: 0, endAt: null }
  return { b, motion }
}

/** A 精華 for a moment marked: a little before it and after, inside the video. */
export function rangeAround(at: number, duration: number): Range {
  return { start: Math.max(0, at - HIGHLIGHT_BEFORE), end: Math.min(duration, at + HIGHLIGHT_AFTER) }
}

/** The scores' changes, for the dots along the timeline: each score tap's moment and team. */
export const scoreDots = (taps: Tap[]) => taps.filter((t): t is Tap & { k: 'score' } => t.k === 'score' && t.d > 0)

/* ---------- the scorebug as pictures, for the app to lay over a 精華 ---------- */

const FPS = 30

/** The brand mark and its credit, loaded (for pictures drawn at once rather than frame by frame). */
export async function loadBrand(): Promise<Brand> {
  const brand: Brand = { wordmark: new Image(), credit: new Image() }
  brand.wordmark.src = wordmarkSvg
  brand.credit.src = dbjSvg
  await Promise.all([brand.wordmark.decode(), brand.credit.decode()].map((p) => p.catch(() => undefined)))
  return brand
}

/** The brand mark alone on a clear picture the video's size (base64 PNG). */
export function brandPicture(brand: Brand, w: number, h: number): string {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  paintOverlay(c.getContext('2d')!, brand, null, 0, w, h)
  return c.toDataURL('image/png').split(',')[1] ?? ''
}

/**
 * The scorebug over `r`, as pictures: one each time what it shows changes (the clock's seconds, a
 * score's roll, a three…), checked 30 times a second, each cut to the scorebug's own box.
 */
export async function bugFrames(p: EditProject, r: Range): Promise<BugFrame[]> {
  const { width: W, height: H } = p.video
  const names = p.bug.game + p.bug.away + p.bug.home
  await document.fonts?.load('20px "Dela Gothic One"', names.toUpperCase() || 'A').catch(() => undefined)
  const full = document.createElement('canvas')
  full.width = W
  full.height = H
  const fctx = full.getContext('2d')!
  const cut = document.createElement('canvas')
  const cctx = cut.getContext('2d')!
  const frames: BugFrame[] = []
  let last = ''
  for (let i = 0; ; i++) {
    // the first picture covers the start exactly, the rest each frame after
    const t = Math.min(r.end, r.start + i / FPS)
    const { b, motion } = bugAt(p, t)
    setScoreMotion(motion)
    const ms = t * 1000
    const key = overlayKey(b, ms)
    if (key !== last) {
      last = key
      const box = bugBox(b, W, H)
      // room round it for its shadow and the three's panel
      const m = box.h * 0.35
      const x = Math.max(0, Math.floor(box.x - m))
      const y = Math.max(0, Math.floor(box.y - m))
      const w = Math.min(W, Math.ceil(box.x + box.w + m)) - x
      const h = Math.min(H, Math.ceil(box.y + box.h + m)) - y
      paintOverlay(fctx, null, b, ms, W, H)
      cut.width = w
      cut.height = h
      cctx.clearRect(0, 0, w, h)
      cctx.drawImage(full, x, y, w, h, 0, 0, w, h)
      frames.push({ at: t, x, y, png: cut.toDataURL('image/png').split(',')[1] ?? '' })
      // let the page breathe now and then
      if (frames.length % 20 === 0) await new Promise((res) => setTimeout(res, 0))
    }
    if (t >= r.end) break
  }
  return frames
}
