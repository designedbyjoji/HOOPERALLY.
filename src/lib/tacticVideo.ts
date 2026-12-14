/**
 * 戰術版 錄影: draws the board (court, logo, lines, pieces, ball) onto a canvas, frame by frame, so it
 * can be recorded with the microphone into a video. The page itself is DOM + SVG and phones can't
 * record their own screen from a web page, so the video is drawn from the same data instead.
 *
 * Everything is laid out in "page pixels": the court's short side is 360, as on a phone, so piece,
 * ball and stroke sizes match the CSS; the whole thing is then scaled up to the video's size.
 */
import { strokePaths } from './tactics'
import type { TacticLine } from './tactics'

type Team = 't1' | 't2'
type Pos = { x: number; y: number } | null

export interface Scene {
  board: Record<Team, Pos[]>
  /** null = its starting spot above the logo */
  ball: Pos
  lines: TacticLine[]
  draft: TacticLine | null
  /** the piece or ball under the finger: upright-court fractions, may be off the court */
  held: { team: Team | 'ball'; i: number; x: number; y: number } | null
}

const COLORS = { t1: '#168ae2', t2: '#bb3232' }
const INK = '#161616'
const S = 360 // the court's short side
const L = (S * 280) / 150 // its long side
const PIECE = 42
const BALL = 34
const VW = 408 // the frame's short side: the court and a margin, at 9 : 16
const VH = (VW * 16) / 9

/** Output size in video pixels: 720 × 1280, lying down when the court does. */
export function frameSize(wide: boolean): { w: number; h: number } {
  return wide ? { w: 1280, h: 720 } : { w: 720, h: 1280 }
}

const toScreen = (x: number, y: number, wide: boolean) => (wide ? { x: y, y: 1 - x } : { x, y })

export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, wide: boolean): void {
  const { w, h } = frameSize(wide)
  const k = Math.min(w, h) / VW // page pixels → video pixels
  const fw = wide ? VH : VW
  const fh = wide ? VW : VH
  const cw = wide ? L : S
  const ch = wide ? S : L
  const ox = (fw - cw) / 2
  const oy = (fh - ch) / 2
  const at = (x: number, y: number) => {
    const s = toScreen(x, y, wide)
    return { x: ox + s.x * cw, y: oy + s.y * ch }
  }
  // canvas shadows ignore the transform, so they are given in video pixels
  const shadow = (blur: number, dy: number, alpha: number) => {
    ctx.shadowColor = `rgba(0,0,0,${alpha})`
    ctx.shadowBlur = blur * k
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = dy * k
  }
  const noShadow = () => {
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0
  }

  ctx.setTransform(k, 0, 0, k, 0, 0)
  noShadow()
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, fw, fh)

  // the centre line runs on past the sidelines to the edges, as on the page
  ctx.fillStyle = INK
  if (wide) ctx.fillRect(fw / 2 - 2, 0, 4, fh)
  else ctx.fillRect(0, fh / 2 - 2, fw, 4)

  drawCourt(ctx, ox, oy, cw / (wide ? 280 : 150), wide)

  // logo in the centre circle
  const cx = ox + cw / 2
  const cy = oy + ch / 2
  const lr = S * 0.135
  ctx.save()
  shadow(16, 8, 0.3)
  ctx.fillStyle = INK
  ctx.beginPath()
  ctx.arc(cx, cy, lr, 0, Math.PI * 2)
  ctx.fill()
  noShadow()
  const fs = S * 0.029
  ctx.fillStyle = '#fff'
  ctx.font = `${fs}px "Dela Gothic One", "PingFang TC", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const spaced = 'letterSpacing' in ctx
  if (spaced) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${fs * 0.16}px`
  const nudge = spaced ? fs * 0.08 : 0 // the trailing letter-space, as the page's padding-left evens it out
  ctx.fillText('HOOPER.', cx + nudge, cy - fs * 1.1)
  ctx.fillText('RALLY.', cx + nudge, cy + fs * 1.1)
  ctx.restore()

  // tactic lines, under the pieces
  const lines = scene.draft ? [...scene.lines, scene.draft] : scene.lines
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const l of lines) {
    if (l.pts.length < 2) continue
    const { body, cap, dashed } = strokePaths(l.tool, l.pts.map(([x, y]) => at(x, y)))
    ctx.globalAlpha = 0.9
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 7
    ctx.setLineDash([])
    ctx.stroke(new Path2D(`${body} ${cap}`))
    ctx.globalAlpha = 1
    ctx.strokeStyle = INK
    ctx.lineWidth = 3
    if (dashed) ctx.setLineDash([9, 8])
    ctx.stroke(new Path2D(body))
    ctx.setLineDash([])
    ctx.stroke(new Path2D(cap))
  }

  const held = scene.held
  for (const team of ['t1', 't2'] as Team[]) {
    scene.board[team].forEach((p, i) => {
      if (p && !(held?.team === team && held.i === i)) drawPiece(ctx, at(p.x, p.y), team, i, 1, shadow, noShadow)
    })
  }

  if (held?.team !== 'ball') {
    const b = scene.ball ? at(scene.ball.x, scene.ball.y) : { x: cx, y: cy - lr - BALL / 2 - 6 }
    drawBall(ctx, b, 1, shadow, noShadow)
  }

  if (held) {
    const p = at(held.x, held.y)
    if (held.team === 'ball') drawBall(ctx, p, 1.15, shadow, noShadow)
    else drawPiece(ctx, p, held.team, held.i, 1.15, shadow, noShadow)
  }
}

type Shadow = (blur: number, dy: number, alpha: number) => void

function drawPiece(ctx: CanvasRenderingContext2D, p: { x: number; y: number }, team: Team, i: number, scale: number, shadow: Shadow, noShadow: () => void) {
  const r = (PIECE / 2) * scale
  ctx.save()
  shadow(10, 5, 0.35)
  ctx.fillStyle = COLORS[team]
  ctx.beginPath()
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
  ctx.fill()
  noShadow()
  ctx.fillStyle = '#fff'
  ctx.font = `${15 * scale}px "Dela Gothic One", "PingFang TC", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(i + 1), p.x, p.y + 1)
  ctx.restore()
}

const SEAMS = new Path2D('M1 20h38M20 1v38M7.5 6.5c5.2 4.6 5.2 22.4 0 27M32.5 6.5c-5.2 4.6-5.2 22.4 0 27')

function drawBall(ctx: CanvasRenderingContext2D, p: { x: number; y: number }, scale: number, shadow: Shadow, noShadow: () => void) {
  ctx.save()
  ctx.translate(p.x, p.y)
  ctx.scale((BALL / 40) * scale, (BALL / 40) * scale)
  ctx.translate(-20, -20)
  shadow(6, 4, 0.35)
  ctx.fillStyle = '#ef7d22'
  ctx.beginPath()
  ctx.arc(20, 20, 19, 0, Math.PI * 2)
  ctx.fill()
  noShadow()
  const g = ctx.createRadialGradient(14, 12, 0, 14, 12, 30)
  g.addColorStop(0, 'rgba(255,255,255,.28)')
  g.addColorStop(0.6, 'rgba(255,255,255,0)')
  g.addColorStop(1, 'rgba(0,0,0,.22)')
  ctx.fillStyle = g
  ctx.fill()
  ctx.strokeStyle = '#2a1608'
  ctx.lineWidth = 1.8
  ctx.setLineDash([])
  ctx.stroke()
  ctx.stroke(SEAMS)
  ctx.restore()
}

/** The same drawing as the page's <Court>, in decimetres (FIBA, 15 m × 28 m). */
function drawCourt(ctx: CanvasRenderingContext2D, ox: number, oy: number, u: number, wide: boolean) {
  ctx.save()
  ctx.translate(ox, oy)
  ctx.scale(u, u)
  if (wide) {
    ctx.translate(0, 150)
    ctx.rotate(-Math.PI / 2)
  }
  ctx.strokeStyle = INK
  ctx.lineWidth = 3 / u
  ctx.lineJoin = 'round'
  ctx.setLineDash([])
  const line = (d: string) => ctx.stroke(new Path2D(d))
  const circle = (x: number, y: number, r: number) => line(`M${x + r} ${y} A${r} ${r} 0 1 0 ${x - r} ${y} A${r} ${r} 0 1 0 ${x + r} ${y}`)

  for (const [flip, color] of [[false, COLORS.t1], [true, COLORS.t2]] as const) {
    const y = (v: number) => (flip ? 280 - v : v)
    const toward = flip ? 0 : 1
    ctx.fillStyle = color
    ctx.fillRect(50.5, flip ? 280 - 58 : 0, 49, 58)
    ctx.strokeRect(50.5, flip ? 280 - 58 : 0, 49, 58)
    circle(75, y(58), 18)
    line(`M66 ${y(12)} H84 M75 ${y(12)} V${y(13.5)}`)
    circle(75, y(15.75), 2.25)
    line(`M9 ${y(0)} V${y(29.9)} A67.5 67.5 0 0 ${1 - toward} 141 ${y(29.9)} V${y(0)}`)
    line(`M0 ${y(83.25)} h4 M150 ${y(83.25)} h-4`)
  }
  ctx.strokeRect(0, 0, 150, 280)
  line('M0 140 H150')
  circle(75, 140, 18)
  line('M150 117.5 h5 M150 162.5 h5')
  ctx.restore()
}

/** Video formats to try, best first: MP4 goes into iPhone's 照片; WebM where that's all there is. */
const TYPES = [
  'video/mp4;codecs="avc1.42E01E,mp4a.40.2"',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
]

export function pickVideoType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return undefined
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t))
}

export function canRecord(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype &&
    typeof Path2D !== 'undefined'
  )
}
