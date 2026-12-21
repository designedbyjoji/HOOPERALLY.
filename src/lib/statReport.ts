import wordmarkSvg from '../assets/HOOPERALLY..svg?raw'
import dbjSvg from '../assets/DBJ.svg?raw'
import { formatClock } from './gameClock'
import { canvasesToPdf } from './pdf'
import {
  COLORS, COLS, FOUL_OUT, compareRows, compute, eff, elapsedAt, isOne, isOver, fga, fgm, leftAt, pct, periodLabel, reb, startOf,
} from './statTable'
import type { Box, Line, P, Saved, Side } from './statTable'
import { DBJ_ASPECT } from './brand'

/**
 * 紀錄台's 比賽數據 PDF: A4 landscape.
 * Page 1: the score, the game's leaders, 各節比分, 比分走勢 and 團隊數據.
 * Then each team's box score (both on one page when they fit).
 * Every page: the HOOPERALLY. wordmark on top; the wordmark, Designed by Joji credit and copyright below.
 */

const W = 842
const H = 595
const M = 32
const S = 3 // pixels per point
const HEAD = 58
const FOOT = 34
const SANS = `'Chiron Hei HK', 'PingFang TC', 'Noto Sans TC', sans-serif`
const DISPLAY = `'Dela Gothic One', ${SANS}`
const NUM = `'Helvetica Neue', Helvetica, Roboto, Arial, ${SANS}`
const BRAND = '#641919'
const INK = '#161616'
const MUTED = '#77736e'
const RULE = '#e4e1dc'
const ZEBRA = '#f6f5f2'
export const COPYRIGHT = '© 2026 Designed by Joji. All Rights Reserved.'

type Ctx = CanvasRenderingContext2D
interface Assets { light: HTMLImageElement | null; dark: HTMLImageElement | null; credit: HTMLImageElement | null }

const svgUrl = (svg: string, color: string) =>
  'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/fill="white"/g, `fill="${color}"`))
const loadImage = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })

const pad2 = (n: number) => String(n).padStart(2, '0')
const stamp = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function text(ctx: Ctx, s: string, x: number, y: number, font: string, color = INK, align: CanvasTextAlign = 'left', maxW?: number) {
  ctx.font = font
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'
  let t = s
  if (maxW && ctx.measureText(t).width > maxW) {
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1)
    t += '…'
  }
  ctx.fillText(t, x, y)
}

function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fillStyle = fill
  ctx.fill()
}

function newPage(): { c: HTMLCanvasElement; ctx: Ctx } {
  const c = document.createElement('canvas')
  c.width = W * S
  c.height = H * S
  const ctx = c.getContext('2d')!
  ctx.scale(S, S)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, H)
  return { c, ctx }
}

function frame(ctx: Ctx, a: Assets, st: Saved, subtitle: string, page: number, pages: number) {
  // header: the maroon band with the wordmark
  ctx.fillStyle = BRAND
  ctx.fillRect(0, 0, W, HEAD)
  if (a.light) ctx.drawImage(a.light, M, 21, 16 * (332 / 25), 16)
  text(ctx, 'GAME REPORT', W - M, 27, `400 14px ${DISPLAY}`, '#fff', 'right')
  text(ctx, `比賽數據報告 · ${subtitle} · ${stamp(st.startedAt ?? Date.now())}`, W - M, 43, `500 8.5px ${SANS}`, 'rgba(255,255,255,.75)', 'right')

  // footer: wordmark | credit, then the copyright and page number
  const fy = H - FOOT + 8
  ctx.fillStyle = RULE
  ctx.fillRect(M, fy, W - 2 * M, 0.75)
  if (a.dark) ctx.drawImage(a.dark, M, fy + 11, 9 * (332 / 25), 9)
  const dx = M + 9 * (332 / 25) + 10
  ctx.fillStyle = '#c9c5bf'
  ctx.fillRect(dx, fy + 9, 0.75, 13)
  if (a.credit) ctx.drawImage(a.credit, dx + 10, fy + 5, 21 * DBJ_ASPECT, 21)
  text(ctx, `${COPYRIGHT}   ${page} / ${pages}`, W - M, fy + 19, `500 7.5px ${SANS}`, MUTED, 'right')
}

function sectionTitle(ctx: Ctx, s: string, x: number, y: number) {
  ctx.fillStyle = INK
  ctx.fillRect(x, y - 9, 3, 11)
  text(ctx, s, x + 8, y, `700 11px ${SANS}`)
}

/* ---------- page 1 ---------- */

function hero(ctx: Ctx, st: Saved, box: Box, now: number, y: number) {
  const h = 84
  rrect(ctx, M, y, W - 2 * M, h, 12, INK)
  const mid = W / 2
  const [a, b] = [box.teams[0].score, box.teams[1].score]
  const left = leftAt(st, now)
  const over = isOver(st, box, now) && a !== b
  for (const s of [0, 1] as Side[]) {
    const right = s === 1
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(M, y, W - 2 * M, h, 12)
    ctx.clip()
    ctx.fillStyle = COLORS[s]
    ctx.fillRect(right ? mid + 120 : M, y, mid - 120 - M, 5)
    ctx.restore()
    const nx = right ? W - M - 22 : M + 22
    text(ctx, st.teams[s].name, nx, y + 36, `400 15px ${DISPLAY}`, '#fff', right ? 'right' : 'left', 230)
    const won = over && box.teams[s].score > box.teams[1 - s].score
    if (won) text(ctx, 'WIN', nx, y + 62, `800 10px ${NUM}`, '#f2ae3d', right ? 'right' : 'left')
    text(ctx, String(box.teams[s].score), right ? mid + 100 : mid - 100, y + 60, `800 44px ${NUM}`, '#fff', right ? 'left' : 'right')
  }
  ctx.fillStyle = 'rgba(255,255,255,.06)'
  ctx.fillRect(mid - 80, y, 160, h)
  const status = over ? '終場 FINAL' : `${periodLabel(st, st.period)} ${formatClock(left)} · 進行中`
  ctx.font = `800 9px ${SANS}`
  const sw = ctx.measureText(status).width + 18
  rrect(ctx, mid - sw / 2, y + 18, sw, 17, 8.5, '#fff')
  text(ctx, status, mid, y + 30, `800 9px ${SANS}`, INK, 'center')
  text(ctx, ':', mid, y + 58, `800 26px ${NUM}`, 'rgba(255,255,255,.5)', 'center')
  const rule = `${st.periods === 4 ? '四節' : '上下半場'} · 每${st.periods === 4 ? '節' : '半場'} ${st.periodMin} 分鐘 · ${st.size} 對 ${st.size}`
  text(ctx, rule, mid, y + 74, `500 7.5px ${SANS}`, 'rgba(255,255,255,.55)', 'center')
  return h
}

function leaders(ctx: Ctx, st: Saved, box: Box, y: number) {
  type Pick = { p?: P; side: Side; v: number }
  const best = (f: (l: Line) => number): Pick | null => {
    let out: Pick | null = null
    for (const s of [0, 1] as Side[]) {
      for (const p of st.teams[s].players) {
        const l = box.lines[s].get(p.id)
        if (!l) continue
        const v = f(l)
        if (!out || v > out.v) out = { p, side: s, v }
      }
    }
    return out && out.v > 0 ? out : null
  }
  const tiles: [string, Pick | null, string][] = [
    ['得分王', best((l) => l.pts), '分'],
    ['籃板王', best(reb), '籃板'],
    ['助攻王', best((l) => l.ast), '助攻'],
    ['效率值最高', best(eff), 'EFF'],
  ]
  const gap = 10
  const w = (W - 2 * M - gap * 3) / 4
  const h = 50
  tiles.forEach(([label, pick], i) => {
    const x = M + i * (w + gap)
    rrect(ctx, x, y, w, h, 9, ZEBRA)
    text(ctx, label, x + 12, y + 17, `700 8px ${SANS}`, MUTED)
    if (!pick) {
      text(ctx, '—', x + 12, y + 38, `700 12px ${SANS}`, MUTED)
      return
    }
    ctx.fillStyle = COLORS[pick.side]
    ctx.beginPath()
    ctx.arc(x + 16, y + 34, 4, 0, Math.PI * 2)
    ctx.fill()
    const name = `${pick.p?.num ? `#${pick.p.num} ` : ''}${pick.p?.name ?? ''}`
    text(ctx, name, x + 25, y + 38, `700 11.5px ${SANS}`, INK, 'left', w - 90)
    text(ctx, `${pick.v}`, x + w - 12 - (tiles[i][2] === 'EFF' ? 22 : ctx.measureText(tiles[i][2]).width + 4), y + 39, `800 20px ${NUM}`, INK, 'right')
    text(ctx, tiles[i][2], x + w - 12, y + 39, `700 8px ${SANS}`, MUTED, 'right')
  })
  return h
}

function periodTable(ctx: Ctx, st: Saved, box: Box, x: number, y: number, w: number) {
  sectionTitle(ctx, '各節比分', x, y)
  y += 12
  const n = Math.max(st.period, st.periods)
  const nameW = 120
  const cw = (w - nameW) / (n + 1)
  const rh = 20
  text(ctx, '隊伍', x + 6, y + 13, `700 8px ${SANS}`, MUTED)
  for (let p = 1; p <= n; p++) text(ctx, periodLabel(st, p), x + nameW + cw * (p - 0.5), y + 13, `700 8px ${NUM}`, MUTED, 'center')
  text(ctx, '總分', x + nameW + cw * (n + 0.5), y + 13, `700 8px ${SANS}`, MUTED, 'center')
  ctx.fillStyle = RULE
  ctx.fillRect(x, y + rh - 1, w, 0.75)
  for (const s of [0, 1] as Side[]) {
    const ry = y + rh * (s + 1)
    if (s === 1) rrect(ctx, x, ry, w, rh, 0, ZEBRA)
    ctx.fillStyle = COLORS[s]
    ctx.fillRect(x + 6, ry + 6, 8, 8)
    text(ctx, st.teams[s].name, x + 20, ry + 14, `700 9.5px ${SANS}`, INK, 'left', nameW - 26)
    for (let p = 1; p <= n; p++) {
      text(ctx, p > st.period ? '' : String(box.teams[s].byPeriod[p - 1] ?? 0), x + nameW + cw * (p - 0.5), ry + 14, `600 10px ${NUM}`, INK, 'center')
    }
    text(ctx, String(box.teams[s].score), x + nameW + cw * (n + 0.5), ry + 14.5, `800 12px ${NUM}`, INK, 'center')
  }
  return 12 + rh * 3
}

function leadChart(ctx: Ctx, st: Saved, box: Box, now: number, x: number, y: number, w: number, h: number) {
  sectionTitle(ctx, '比分走勢', x, y)
  // legend
  let lx = x + w
  for (const s of [1, 0] as Side[]) {
    const label = `${st.teams[s].name} 領先`
    ctx.font = `600 8px ${SANS}`
    lx -= ctx.measureText(label).width
    text(ctx, label, lx, y, `600 8px ${SANS}`, MUTED)
    ctx.fillStyle = COLORS[s]
    ctx.fillRect(lx - 12, y - 7, 8, 8)
    lx -= 22
  }
  const top0 = y + 12
  const padL = 22
  const plotH = h - 30
  const pts = box.trend
  const nP = Math.max(st.period, st.periods)
  const timed = box.clockUsed
  const end = timed ? Math.max(startOf(st, nP + 1), 1) : Math.max(pts.length, 10)
  const keyOf = (i: number) => (timed ? pts[i].t : i)
  const lastKey = timed ? Math.max(elapsedAt(st, now), pts[pts.length - 1].t) : pts.length - 1
  const maxAbs = Math.max(4, ...pts.map((p) => Math.abs(p.a - p.b)))
  const top = Math.ceil(maxAbs / 4) * 4
  const X = (k: number) => x + padL + (Math.max(0, Math.min(k, end)) / end) * (w - padL)
  const Y = (d: number) => top0 + ((top - d) / (2 * top)) * plotH
  const y0 = Y(0)

  ctx.lineWidth = 0.6
  for (const v of [top, top / 2, -top / 2, -top]) {
    ctx.strokeStyle = RULE
    ctx.beginPath()
    ctx.moveTo(x + padL, Y(v))
    ctx.lineTo(x + w, Y(v))
    ctx.stroke()
    text(ctx, String(Math.abs(v)), x + padL - 5, Y(v) + 3, `600 7px ${NUM}`, MUTED, 'right')
  }
  for (let p = 1; p <= nP; p++) {
    let a: number
    let b: number
    if (timed) {
      a = startOf(st, p)
      b = startOf(st, p + 1)
    } else {
      const first = (q: number) => {
        if (q > st.period) return end
        const i = pts.findIndex((t, j) => j > 0 && t.period >= q)
        return i < 0 ? lastKey + 0.5 : i - 0.5
      }
      a = p === 1 ? 0 : first(p)
      b = p === nP ? end : first(p + 1)
    }
    if (p > 1 && a < end) {
      ctx.strokeStyle = '#cfcbc5'
      ctx.setLineDash([2, 2])
      ctx.beginPath()
      ctx.moveTo(X(a), top0)
      ctx.lineTo(X(a), top0 + plotH)
      ctx.stroke()
      ctx.setLineDash([])
    }
    if (b > a) text(ctx, periodLabel(st, p), (X(a) + X(b)) / 2, top0 + plotH + 12, `600 7.5px ${NUM}`, MUTED, 'center')
  }

  const path = new Path2D()
  path.moveTo(X(0), y0)
  pts.forEach((p, i) => {
    if (i) path.lineTo(X(keyOf(i)), Y(pts[i - 1].a - pts[i - 1].b))
    path.lineTo(X(keyOf(i)), Y(p.a - p.b))
  })
  const last = pts[pts.length - 1]
  path.lineTo(X(lastKey), Y(last.a - last.b))
  const area = new Path2D(path)
  area.lineTo(X(lastKey), y0)
  area.closePath()
  for (const s of [0, 1] as Side[]) {
    ctx.save()
    ctx.beginPath()
    if (s === 0) ctx.rect(x, top0 - 2, w, y0 - top0 + 2)
    else ctx.rect(x, y0, w, plotH)
    ctx.clip()
    ctx.globalAlpha = 0.25
    ctx.fillStyle = COLORS[s]
    ctx.fill(area)
    ctx.restore()
  }
  ctx.strokeStyle = '#9b968f'
  ctx.lineWidth = 0.75
  ctx.beginPath()
  ctx.moveTo(x + padL, y0)
  ctx.lineTo(x + w, y0)
  ctx.stroke()
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.5
  ctx.lineJoin = 'round'
  ctx.stroke(path)
  text(ctx, `最大領先 ${st.teams[0].name} ${box.teams[0].maxLead} 分、${st.teams[1].name} ${box.teams[1].maxLead} 分 · 領先易手 ${box.leadChanges} 次 · 平手 ${box.ties} 次`, x, top0 + plotH + 26, `500 7.5px ${SANS}`, MUTED, 'left', w)
}

function teamCompare(ctx: Ctx, st: Saved, box: Box, x: number, y: number, w: number) {
  sectionTitle(ctx, '團隊數據', x, y)
  y += 10
  const rows = compareRows(st, box)
  if (isOne(st)) {
    // one-team mode: our numbers as a list; 最大領先、團隊犯規、暫停 also give the opponent's
    ctx.fillStyle = COLORS[0]
    ctx.fillRect(x, y + 5, 8, 8)
    text(ctx, st.teams[0].name, x + 12, y + 12.5, `400 9px ${DISPLAY}`, INK, 'left', w - 20)
    y += 20
    const rh = (H - FOOT - 8 - y) / rows.length
    rows.forEach((r, i) => {
      const ry = y + i * rh
      if (i % 2 === 1) rrect(ctx, x, ry - 1, w, rh, 0, ZEBRA)
      const base = ry + rh / 2 + 3
      text(ctx, r.label, x + 8, base, `600 8.5px ${SANS}`, MUTED)
      const value = String(r.text?.[0] ?? r.v[0])
      text(ctx, value, x + w - 8, base, `800 10px ${NUM}`, INK, 'right')
      if (r.team) {
        ctx.font = `800 10px ${NUM}`
        const vw = ctx.measureText(value).width
        text(ctx, `${st.teams[1].name} ${r.v[1]}　`, x + w - 8 - vw, base, `600 8px ${SANS}`, MUTED, 'right')
      }
    })
    return
  }
  for (const s of [0, 1] as Side[]) {
    const right = s === 1
    const tx = right ? x + w : x
    ctx.fillStyle = COLORS[s]
    ctx.fillRect(right ? tx - 8 : tx, y + 5, 8, 8)
    text(ctx, st.teams[s].name, right ? tx - 12 : tx + 12, y + 12.5, `400 9px ${DISPLAY}`, INK, right ? 'right' : 'left', w / 2 - 30)
  }
  y += 20
  const rh = (H - FOOT - 8 - y) / rows.length
  rows.forEach((r, i) => {
    const ry = y + i * rh
    text(ctx, String(r.text?.[0] ?? r.v[0]), x, ry + 10, `700 9px ${NUM}`, INK, 'left')
    text(ctx, r.label, x + w / 2, ry + 10, `600 8px ${SANS}`, MUTED, 'center')
    text(ctx, String(r.text?.[1] ?? r.v[1]), x + w, ry + 10, `700 9px ${NUM}`, INK, 'right')
    const sum = r.v[0] + r.v[1]
    const by = ry + 14
    rrect(ctx, x, by, w, 3, 1.5, '#ece9e4')
    if (sum > 0) {
      const aw = (r.v[0] / sum) * w
      const bw = (r.v[1] / sum) * w
      if (aw > 0) rrect(ctx, x, by, Math.max(aw - 1, 1.5), 3, 1.5, COLORS[0])
      if (bw > 0) rrect(ctx, x + w - bw + 1, by, Math.max(bw - 1, 1.5), 3, 1.5, COLORS[1])
    }
  })
}

/* ---------- box score pages ---------- */

const NAME_W = 140

function boxHeight(rows: number, rh: number) {
  return 30 + 18 + rows * rh + rh * 2 + 4
}

function boxScore(ctx: Ctx, st: Saved, box: Box, s: Side, y: number, rh: number) {
  const team = st.teams[s]
  const x = M
  const w = W - 2 * M
  rrect(ctx, x, y, w, 26, 8, COLORS[s])
  text(ctx, team.name, x + 14, y + 18, `400 13px ${DISPLAY}`, '#fff', 'left', w - 120)
  text(ctx, `${box.teams[s].score}`, x + w - 14, y + 19.5, `800 17px ${NUM}`, '#fff', 'right')
  y += 30
  const cw = (w - NAME_W) / COLS.length
  const cx = (i: number) => x + NAME_W + cw * (i + 0.5)
  text(ctx, '球員', x + 8, y + 12, `700 8px ${SANS}`, MUTED)
  COLS.forEach((c, i) => text(ctx, c.h, cx(i), y + 12, `700 8px ${SANS}`, MUTED, 'center'))
  y += 18
  ctx.fillStyle = INK
  ctx.fillRect(x, y - 1, w, 0.75)

  const starters = new Set(team.starters)
  const players = team.players.filter((p) => box.lines[s].has(p.id))
  const fs = Math.min(9.5, rh * 0.55)
  players.forEach((p, i) => {
    const l = box.lines[s].get(p.id)!
    const ry = y + i * rh
    if (i % 2 === 1) rrect(ctx, x, ry, w, rh, 0, ZEBRA)
    const base = ry + rh / 2 + fs * 0.36
    if (p.num) text(ctx, `#${p.num}`, x + 8, base, `800 ${fs - 1}px ${NUM}`, MUTED)
    text(ctx, p.name, x + 30, base, `700 ${fs}px ${SANS}`, INK, 'left', NAME_W - 66)
    if (starters.has(p.id)) text(ctx, '先發', x + NAME_W - 8, base, `600 ${fs - 2}px ${SANS}`, MUTED, 'right')
    COLS.forEach((c, j) => {
      const v = String(c.v(l))
      const hot = (c.h === '得分' && l.pts > 0) || c.h === 'EFF'
      const color = c.h === '犯規' && l.pf >= FOUL_OUT ? '#bb3232' : INK
      text(ctx, v, cx(j), base, `${hot ? 800 : 500} ${fs}px ${NUM}`, color, 'center')
    })
  })
  y += players.length * rh
  ctx.fillStyle = INK
  ctx.fillRect(x, y, w, 0.75)
  const t = box.teams[s].line
  const base = y + rh / 2 + fs * 0.36
  text(ctx, '全隊', x + 8, base, `800 ${fs}px ${SANS}`)
  COLS.forEach((c, j) => c.h !== '時間' && text(ctx, String(c.v(t)), cx(j), base, `800 ${fs}px ${NUM}`, INK, 'center'))
  const pb = base + rh
  text(ctx, '命中率', x + 8, pb, `600 ${fs - 1}px ${SANS}`, MUTED)
  const rate: Record<string, string> = { 投籃: pct(fgm(t), fga(t)), 兩分: pct(t.m2, t.a2), 三分: pct(t.m3, t.a3), 罰球: pct(t.fm, t.fa) }
  COLS.forEach((c, j) => rate[c.h] && text(ctx, rate[c.h], cx(j), pb, `600 ${fs - 1}px ${NUM}`, MUTED, 'center'))
  return boxHeight(players.length, rh)
}

const NOTE = 'EFF 效率值＝得分＋籃板＋助攻＋抄截＋阻攻－投籃未進－罰球未進－失誤　·　TS% 真實命中率＝得分 ÷（2 ×（投籃出手＋0.44 × 罰球出手））　·　+/- 正負值＝球員在場時的得失分差'

/* ---------- the report ---------- */

async function loadFonts(st: Saved) {
  if (!document.fonts?.load) return
  const names = st.teams.flatMap((t) => [t.name, ...t.players.map((p) => p.name)]).join('')
  const all = names + NOTE + COPYRIGHT + '比賽數據報告各節比分走勢團隊命中率球員全隊先發得分王籃板助攻效率值最高終場進行中隊伍總分領先易手平手四節上下半場每分鐘對快攻禁區二次進攻板凳最大犯規暫停失誤抄截阻攻時間兩三罰投防守'
  await Promise.all([
    document.fonts.load(`400 14px ${DISPLAY}`, st.teams.map((t) => t.name).join('') + 'GAME REPORT'),
    document.fonts.load(`500 10px ${SANS}`, all),
    document.fonts.load(`700 10px ${SANS}`, all),
    document.fonts.load(`800 10px ${SANS}`, all),
  ]).catch(() => undefined)
}

export async function buildReport(st: Saved, now: number): Promise<File> {
  const box = compute(st, now)
  const [assets] = await Promise.all([
    Promise.all([loadImage(svgUrl(wordmarkSvg, '#ffffff')), loadImage(svgUrl(wordmarkSvg, INK)), loadImage(svgUrl(dbjSvg, INK))]).then(([light, dark, credit]) => ({ light, dark, credit })),
    loadFonts(st),
  ])

  // lay out the box scores first, to know how many pages there are
  const avail = H - FOOT - HEAD - 18 - 22 // room under the header, above the note line
  const rowsOf = (s: Side) => st.teams[s].players.filter((p) => box.lines[s].has(p.id)).length
  const both = boxHeight(rowsOf(0), 17) + 14 + boxHeight(rowsOf(1), 17) <= avail
  // one-team mode: only our box score (the opponent has no players)
  const groups: Side[][] = isOne(st) ? [[0]] : both ? [[0, 1]] : [[0], [1]]
  const total = 1 + groups.length
  const subtitle = `${st.teams[0].name} vs ${st.teams[1].name}`
  const pages: HTMLCanvasElement[] = []

  // page 1
  {
    const { c, ctx } = newPage()
    frame(ctx, assets, st, subtitle, 1, total)
    let y = HEAD + 14
    y += hero(ctx, st, box, now, y) + 12
    y += leaders(ctx, st, box, y) + 24
    const colW = (W - 2 * M - 30) / 2
    const ly = y + periodTable(ctx, st, box, M, y, colW) + 26
    leadChart(ctx, st, box, now, M, ly, colW, H - FOOT - 22 - ly)
    teamCompare(ctx, st, box, M + colW + 30, y, colW)
    pages.push(c)
  }

  groups.forEach((g, i) => {
    const { c, ctx } = newPage()
    frame(ctx, assets, st, subtitle, i + 2, total)
    let y = HEAD + 18
    const rows = g.reduce<number>((n, s) => n + rowsOf(s), 0)
    // rows shrink to keep a big roster on one page
    const fixed = g.length * boxHeight(0, 0) + (g.length - 1) * 14
    const rh = Math.max(9, Math.min(18, (avail - fixed) / (rows + 2 * g.length)))
    for (const s of g) y += boxScore(ctx, st, box, s, y, rh) + 14
    if (i === groups.length - 1) text(ctx, NOTE, M, H - FOOT - 4, `500 7px ${SANS}`, MUTED, 'left', W - 2 * M)
    pages.push(c)
  })

  const blob = await canvasesToPdf(pages, W, H, `HOOPERALLY. 比賽數據報告 ${subtitle}`)
  const d = new Date(st.startedAt ?? now)
  const safe = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, '')
  const name = `HOOPERALLY-${safe(st.teams[0].name)}vs${safe(st.teams[1].name)}-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}.pdf`
  return new File([blob], name, { type: 'application/pdf' })
}
