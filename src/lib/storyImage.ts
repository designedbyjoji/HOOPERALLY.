import QRCode from 'qrcode'
import personSvg from '../assets/icons/person.svg?raw'
import bill100Svg from '../assets/icons/bill-100.svg?raw'
import pinSvg from '../assets/icons/pin.svg?raw'
import dbjSvg from '../assets/DBJ.svg?raw'
import type { Court, Game } from '../types'
import { formatDotDate, INTENSITY_EN, INTENSITY_LABEL, MAX_PLAYERS } from './utils'
import { gameUrl } from './returnTo'
import { DBJ_ASPECT, DBJ_STORY_H } from './brand'
import { finishStory, layerLike } from './storyLayers'

/**
 * 發限動: the game info card drawn as a 1080 × 1920 Instagram story, with the QR code (the game's link)
 * where the host sits in the app, and "YOU. UP NEXT. · HOOPERALLY. | joji" under the card.
 * Positions follow the Figma story frame. Drawn on a canvas so it looks the same on every phone.
 */

const W = 1080
const H = 1920
const BG = '#641919'
const CARD = '#161616'

// Figma frame (1080 × 1920)
const CARD_X = 66
const CARD_W = 948
const CARD_TOP = 175
const CARD_BOTTOM = 1625
const L = 110 // left edge of the card's content
const R = 960 // right edge of the card's content

const SANS = `'Chiron Hei HK', 'PingFang TC', 'Noto Sans TC', sans-serif`
const DISPLAY = `'Dela Gothic One', ${SANS}`
const SERIF = `'Shuei Mincho', 'Noto Serif TC', 'Songti TC', serif`
const NUM = `'Helvetica Neue', Helvetica, Roboto, Arial, ${SANS}`

const INTENSITY_BG = { high: '#e8322f', mid: '#f2ae3d', low: '#2b8a9c' } as const
const INTENSITY_FG = { high: '#fff', mid: '#161616', low: '#fff' } as const

function loadSvg(svg: string, color?: string): Promise<HTMLImageElement> {
  const src = color ? svg.replace(/fill="white"/g, `fill="${color}"`).replace(/\sfill-opacity="[^"]*"/g, '') : svg
  return loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src))
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function spacing(ctx: CanvasRenderingContext2D, px: number) {
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`
}

/** Break a title into lines that fit `max` px (by character: Chinese has no spaces). */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const ch of [...text]) {
    if (line && ctx.measureText(line + ch).width > max) {
      lines.push(line)
      line = ch.trimStart()
    } else line += ch
  }
  if (line) lines.push(line)
  return lines
}

export async function renderStory(game: Game, court: Court): Promise<File> {
  const limited = game.capacity < MAX_PLAYERS
  const joined = game.playerIds.length
  const when = `${formatDotDate(game.date)}　${game.startTime} - ${game.endTime}`

  // The fonts are split by unicode range: ask for exactly the characters we draw.
  const all = `人數限制收取費用競技強度元/人已加入不限免費${INTENSITY_LABEL[game.intensity]}${INTENSITY_EN[game.intensity]}${game.title}${when}${court.name}0123456789`
  await Promise.all([
    document.fonts.load(`700 30px ${SANS}`, all + 'hooperally.com'),
    document.fonts.load(`400 30px ${SANS}`, all),
    document.fonts.load(`700 80px ${SERIF}`, game.title),
    document.fonts.load(`400 30px ${DISPLAY}`, 'HOOPERALLY.YOUPNEXT'),
  ]).catch(() => {})

  const [qrUrl, seatOn, seatOff, bill, pin, dbj] = await Promise.all([
    QRCode.toDataURL(gameUrl(game.id), { margin: 0, width: 400, errorCorrectionLevel: 'M', color: { dark: '#ffffffff', light: '#00000000' } }),
    loadSvg(personSvg, '#ffffff'),
    loadSvg(personSvg, '#8f8f8f'),
    loadSvg(bill100Svg, '#8f8f8f'),
    loadSvg(pinSvg, '#ffffff'),
    loadSvg(dbjSvg),
  ])
  const qr = await loadImage(qrUrl)

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  // two layers (storyLayers.ts): `canvas` the red backdrop and what's under the card, `cardCanvas` the card
  const backdrop = canvas.getContext('2d')!
  backdrop.textBaseline = 'alphabetic'
  const cardCanvas = layerLike(canvas)
  const cardCtx = cardCanvas.getContext('2d')!
  cardCtx.textBaseline = 'alphabetic'
  let ctx = backdrop

  // A title needing a second line makes the card grow upward: the top half moves up by `up`,
  // the title's last line and everything under it keep their Figma place.
  // Long titles: shrink (84 → 60px) to fit two lines; past that, cut the second line with "…".
  let titleSize = 84
  let titleLines: string[] = []
  for (; titleSize >= 60; titleSize -= 4) {
    ctx.font = `700 ${titleSize}px ${SERIF}`
    spacing(ctx, 3)
    titleLines = wrap(ctx, game.title, R - L)
    if (titleLines.length <= 2) break
  }
  if (titleLines.length > 2) {
    titleSize = 60
    ctx.font = `700 ${titleSize}px ${SERIF}`
    let second = titleLines.slice(1).join('')
    while (second && ctx.measureText(second + '…').width > R - L) second = [...second].slice(0, -1).join('')
    titleLines = [titleLines[0], second + '…']
  }
  const lineH = Math.round(titleSize * 1.24)
  const up = (titleLines.length - 1) * lineH

  // background + card
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, W, H)
  ctx = cardCtx
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.45)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 16
  ctx.fillStyle = CARD
  roundRect(ctx, CARD_X, CARD_TOP - up, CARD_W, CARD_BOTTOM - CARD_TOP + up, 32)
  ctx.fill()
  ctx.restore()

  const label = (text: string, y: number) => {
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'left'
    ctx.font = `700 30px ${SANS}`
    spacing(ctx, 3)
    ctx.fillText(text, L, y)
  }
  const bigValue = (num: string | null, unit: string, y: number) => {
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'left'
    if (num === null) {
      ctx.font = `700 72px ${SANS}`
      spacing(ctx, 6)
      ctx.fillText(unit, L, y)
      return
    }
    ctx.font = `400 110px ${NUM}`
    spacing(ctx, -2)
    ctx.fillText(num, L, y)
    const w = ctx.measureText(num).width
    ctx.font = `700 30px ${SANS}`
    spacing(ctx, 2)
    ctx.fillText(unit, L + w + 8, y)
  }

  const t = -up // shift for the top half

  // 人數限制
  label('人數限制', 278 + t)
  bigValue(limited ? String(game.capacity) : null, limited ? '人' : '不限', 397 + t)
  const seats = limited ? game.capacity : Math.max(joined, 10)
  const empty = Math.max(0, seats - joined)
  const perRow = 10
  const rows = Math.ceil(seats / perRow)
  const scale = rows > 1 ? 0.6 : 1
  const sw = 42 * scale
  const sh = 82 * scale
  const pitch = 54 * scale
  const rowGap = 10 * scale
  const rowsH = rows * sh + (rows - 1) * rowGap
  const seatTop = 397 + t - rowsH
  for (let i = 0; i < seats; i++) {
    const row = Math.floor(i / perRow)
    const inRow = Math.min(perRow, seats - row * perRow)
    const col = i - row * perRow
    const x = R - (inRow - col) * pitch + (pitch - sw)
    ctx.drawImage(i < empty ? seatOff : seatOn, x, seatTop + row * (sh + rowGap), sw, sh)
  }
  ctx.fillStyle = '#9b9b9b'
  ctx.font = `700 28px ${SANS}`
  spacing(ctx, 3)
  ctx.textAlign = 'right'
  ctx.fillText(`${joined}人已加入`, R, 440 + t)

  // 收取費用
  label('收取費用', 530 + t)
  bigValue(game.fee > 0 ? String(game.fee) : null, game.fee > 0 ? '元 / 人' : '免費', 647 + t)
  const bills = game.fee >= 100 ? Math.min(5, Math.floor(game.fee / 100)) : 0
  for (let i = 0; i < bills; i++) ctx.drawImage(bill, R - (bills - i) * 103 + 17, 593 + t, 86, 51)

  // 競技強度
  label('競技強度', 795 + t)
  ctx.font = `700 30px ${SANS}`
  spacing(ctx, 2)
  const zh = INTENSITY_LABEL[game.intensity]
  const zhW = ctx.measureText(zh).width
  ctx.font = `400 29px ${SANS}`
  spacing(ctx, 0)
  const en = INTENSITY_EN[game.intensity]
  const tagW = zhW + ctx.measureText(en).width + 50
  ctx.fillStyle = INTENSITY_BG[game.intensity]
  ctx.fillRect(L, 833 + t, tagW, 72)
  ctx.fillStyle = INTENSITY_FG[game.intensity]
  ctx.textAlign = 'left'
  ctx.font = `700 30px ${SANS}`
  spacing(ctx, 2)
  ctx.fillText(zh, L + 18, 883 + t)
  ctx.font = `400 29px ${SANS}`
  spacing(ctx, 0)
  ctx.fillText(en, L + 18 + zhW + 14, 883 + t)

  // title: the last line sits on the Figma baseline (1130)
  ctx.fillStyle = '#fff'
  ctx.font = `700 ${titleSize}px ${SERIF}`
  spacing(ctx, 3)
  titleLines.forEach((line, i) => ctx.fillText(line, L, 1130 - up + i * lineH))

  // when / where, behind a white bar
  ctx.fillRect(118, 1217, 17, 158)
  ctx.font = `700 40px ${SANS}`
  spacing(ctx, 3)
  ctx.fillText(when, 152, 1265)
  ctx.drawImage(pin, 152, 1324, 23, 37)
  ctx.font = `700 32px ${SANS}`
  spacing(ctx, 2)
  ctx.fillText(court.name, 192, 1357)

  // UP NEXT + QR, where the host sits in the app
  const boxX = 588
  const boxY = 1357
  const boxW = 372
  const boxH = 226
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.6)'
  ctx.shadowOffsetX = 6
  ctx.shadowOffsetY = 6
  const glass = ctx.createLinearGradient(boxX, boxY, boxX + boxW, boxY + boxH)
  glass.addColorStop(0, '#262626')
  glass.addColorStop(0.45, '#181818')
  glass.addColorStop(1, '#1e1e1e')
  ctx.fillStyle = glass
  roundRect(ctx, boxX, boxY, boxW, boxH, 30)
  ctx.fill()
  ctx.restore()
  const rim = ctx.createLinearGradient(boxX, boxY, boxX + boxW, boxY + boxH)
  rim.addColorStop(0, 'rgba(255,255,255,.7)')
  rim.addColorStop(0.5, 'rgba(255,255,255,.3)')
  rim.addColorStop(1, 'rgba(255,255,255,.55)')
  ctx.strokeStyle = rim
  ctx.lineWidth = 2.5
  roundRect(ctx, boxX, boxY, boxW, boxH, 30)
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.font = `400 22px ${DISPLAY}`
  spacing(ctx, 3)
  ctx.fillText('UP', 632, 1457)
  ctx.fillText('NEXT', 632, 1497)
  ctx.drawImage(qr, 762, 1395, 146, 146)

  // HOOPERALLY. on the card
  ctx.fillStyle = '#8c8c8c'
  ctx.font = `400 28px ${DISPLAY}`
  spacing(ctx, 5)
  ctx.fillText('HOOPERALLY.', L, 1527)

  // under the card: YOU. UP NEXT.    HOOPERALLY. | joji
  ctx = backdrop
  ctx.fillStyle = '#fff'
  ctx.font = `400 38px ${DISPLAY}`
  spacing(ctx, 5)
  ctx.fillText('YOU. UP NEXT.', 66, 1704)
  ctx.font = `400 22px ${DISPLAY}`
  spacing(ctx, 3)
  ctx.textAlign = 'right'
  ctx.fillText('HOOPERALLY.', 830, 1703) // ends just before the bar
  ctx.textAlign = 'left'
  ctx.fillRect(850, 1667, 5, 50)
  ctx.drawImage(dbj, 873, 1669, DBJ_STORY_H * DBJ_ASPECT, DBJ_STORY_H)
  // 宣傳: the site's address under YOU. UP NEXT. (as on the player card story)
  ctx.font = `700 26px ${SANS}`
  spacing(ctx, 0)
  ctx.fillText('hooperally.com', 68, 1788)
  // and the site's QR code bottom right, white like the card's own (light-on-dark codes scan fine)
  const site = await QRCode.toDataURL('https://hooperally.com', { margin: 0, width: 336, errorCorrectionLevel: 'M', color: { dark: '#ffffffff', light: '#00000000' } })
    .then((u) => loadImage(u))
    .catch(() => null)
  if (site) {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(site, 1023 - 84, 1726, 84, 84)
  }

  // the sticker: the card with room for its shadow (blur 40, 16 down)
  const top = CARD_TOP - up
  return finishStory(canvas, cardCanvas, { x: CARD_X - 44, y: top - 30, w: CARD_W + 88, h: CARD_BOTTOM - top + 90 }, `hooperally-${game.id}.png`)
}
