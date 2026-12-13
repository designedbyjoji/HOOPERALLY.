/**
 * Tactic lines for 戰術版: the five standard play-diagram strokes, and the geometry that turns a
 * freehand stroke (screen pixels) into SVG paths.
 */

export type Tool = 'cut' | 'pass' | 'dribble' | 'screen' | 'dho'

export const TOOLS: { id: Tool; zh: string; en: string }[] = [
  { id: 'cut', zh: '空手跑位', en: 'Cut' },
  { id: 'pass', zh: '傳球', en: 'Pass' },
  { id: 'dribble', zh: '運球', en: 'Dribble' },
  { id: 'screen', zh: '掩護', en: 'Screen' },
  { id: 'dho', zh: '運球交叉', en: 'DHO' },
]

/** A drawn line. Points are fractions of the upright court (like the pieces), rounded. */
export interface TacticLine {
  tool: Tool
  pts: [number, number][]
}

type P = { x: number; y: number }

const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y)
const fmt = (n: number) => Math.round(n * 10) / 10

/** Smooth curve through the points (quadratic through the midpoints). */
function smooth(pts: P[]): string {
  if (pts.length < 3) return `M${fmt(pts[0].x)} ${fmt(pts[0].y)}` + pts.slice(1).map((p) => ` L${fmt(p.x)} ${fmt(p.y)}`).join('')
  let d = `M${fmt(pts[0].x)} ${fmt(pts[0].y)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const m = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 }
    d += ` Q${fmt(pts[i].x)} ${fmt(pts[i].y)} ${fmt(m.x)} ${fmt(m.y)}`
  }
  const last = pts[pts.length - 1]
  return d + ` L${fmt(last.x)} ${fmt(last.y)}`
}

/** Evenly spaced points along the polyline, every `step` px, with the direction at each. */
function resample(pts: P[], step: number): { p: P; dir: P; at: number }[] {
  const out: { p: P; dir: P; at: number }[] = []
  let at = 0
  let next = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const len = dist(a, b)
    if (len === 0) continue
    const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len }
    while (next <= at + len) {
      const t = next - at
      out.push({ p: { x: a.x + dir.x * t, y: a.y + dir.y * t }, dir, at: next })
      next += step
    }
    at += len
  }
  return out
}

/** Point `back` px before the end of the line, walking back along it (for a steady end direction). */
function pointBack(pts: P[], back: number): P {
  let left = back
  for (let i = pts.length - 1; i > 0; i--) {
    const len = dist(pts[i], pts[i - 1])
    if (len >= left) {
      const t = left / len
      return { x: pts[i].x + (pts[i - 1].x - pts[i].x) * t, y: pts[i].y + (pts[i - 1].y - pts[i].y) * t }
    }
    left -= len
  }
  return pts[0]
}

export function lineLength(pts: P[]): number {
  let n = 0
  for (let i = 1; i < pts.length; i++) n += dist(pts[i - 1], pts[i])
  return n
}

/**
 * SVG for one stroke, in pixels: `body` is the line itself (dashed for a pass), `cap` the arrowhead,
 * screen bar or hand-off ticks at its end.
 */
export function strokePaths(tool: Tool, pts: P[]): { body: string; cap: string; dashed: boolean } {
  const end = pts[pts.length - 1]
  const from = pointBack(pts, 14)
  const len = dist(from, end) || 1
  const u = { x: (end.x - from.x) / len, y: (end.y - from.y) / len } // direction at the end
  const n = { x: -u.y, y: u.x } // normal
  const at = (back: number, side: number) => ({ x: end.x - u.x * back + n.x * side, y: end.y - u.y * back + n.y * side })
  const seg = (a: P, b: P) => `M${fmt(a.x)} ${fmt(a.y)} L${fmt(b.x)} ${fmt(b.y)}`
  const arrow = () => {
    const l = at(13, 7.5)
    const r = at(13, -7.5)
    return `M${fmt(l.x)} ${fmt(l.y)} L${fmt(end.x)} ${fmt(end.y)} L${fmt(r.x)} ${fmt(r.y)}`
  }

  if (tool === 'dribble') {
    // a wave along the path, straightening out just before the arrowhead
    const total = lineLength(pts)
    const samples = resample(pts, 2)
    const stop = Math.max(0, total - 14)
    const wave = samples
      .filter((s) => s.at <= stop)
      .map((s) => {
        const fade = Math.min(1, s.at / 8, (stop - s.at) / 8)
        const off = Math.sin((s.at / 13) * Math.PI * 2) * 5 * Math.max(0, fade)
        return { x: s.p.x - s.dir.y * off, y: s.p.y + s.dir.x * off }
      })
    const body = (wave.length > 1 ? smooth(wave) : `M${fmt(pts[0].x)} ${fmt(pts[0].y)}`) + ` L${fmt(end.x)} ${fmt(end.y)}`
    return { body, cap: arrow(), dashed: false }
  }

  const body = smooth(pts)
  if (tool === 'screen') return { body, cap: seg(at(0, 10), at(0, -10)), dashed: false }
  if (tool === 'dho') return { body, cap: seg(at(6, 9), at(6, -9)) + ' ' + seg(at(15, 9), at(15, -9)), dashed: false }
  return { body, cap: arrow(), dashed: tool === 'pass' }
}
