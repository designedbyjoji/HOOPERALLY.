import QRCode from 'qrcode'
import personSvg from '../assets/icons/person.svg?raw'
import bill100Svg from '../assets/icons/bill-100.svg?raw'
import pinSvg from '../assets/icons/pin.svg?raw'
import type { Court, Game } from '../types'
import { formatDotDate, INTENSITY_EN, INTENSITY_LABEL, MAX_PLAYERS } from './utils'
import { gameUrl } from './returnTo'

/**
 * 發限動: the game info card drawn as a 1080 × 1920 Instagram story, with the QR code (the game's link)
 * where the host sits in the app. Drawn on a canvas so it looks the same on every phone.
 */

const W = 1080
const H = 1920
const BG = '#641919'
const CARD = '#161616'
const CARD_X = 60
const CARD_W = W - CARD_X * 2
const PAD = 72

const SANS = `'Chiron Hei HK', 'PingFang TC', 'Noto Sans TC', sans-serif`
const DISPLAY = `'Dela Gothic One', ${SANS}`
const SERIF = `'Shuei Mincho', 'Noto Serif TC', 'Songti TC', serif`
const NUM = `'Helvetica Neue', Helvetica, Roboto, Arial, ${SANS}`

const INTENSITY_BG = { high: '#d9413a', mid: '#f2ae3d', low: '#2b8a9c' } as const
const INTENSITY_FG = { high: '#fff', mid: '#161616', low: '#fff' } as const

const MAPS_PIN = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="26" viewBox="0 0 18 26"><path d="M9 0a9 9 0 0 0-6.9 14.8L9 7.6V0z" fill="#4285F4"/><path d="M9 0v7.6l6.9 7.2A9 9 0 0 0 9 0z" fill="#EA4335"/><path d="M2.1 14.8C4.6 17.9 7.6 20.6 9 26V7.6z" fill="#34A853"/><path d="M15.9 14.8 9 7.6V26c1.4-5.4 4.4-8.1 6.9-11.2z" fill="#FBBC04"/><circle cx="9" cy="9" r="3.3" fill="#fff"/></svg>`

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

export async function renderStory(game: Game, court: Court): Promise<Blob> {
  const limited = game.capacity < MAX_PLAYERS
  const joined = game.playerIds.length
  const when = `${formatDotDate(game.date)}　${game.startTime} - ${game.endTime}`

  // The fonts are split by unicode range: ask for exactly the characters we draw.
  const all = `人數限制收取費用競技強度元/人已加入不限免費${INTENSITY_LABEL[game.intensity]}${INTENSITY_EN[game.intensity]}${game.title}${when}${court.name}0123456789`
  await Promise.all([
    document.fonts.load(`700 30px ${SANS}`, all),
    document.fonts.load(`400 30px ${SANS}`, all),
    document.fonts.load(`700 80px ${SERIF}`, game.title),
    document.fonts.load(`400 30px ${DISPLAY}`, 'HOOPERALLY.UPNEXT'),
  ]).catch(() => {})

  const [qrUrl, seatOn, seatOff, bill, pin, mapsPin] = await Promise.all([
    QRCode.toDataURL(gameUrl(game.id), { margin: 0, width: 400, errorCorrectionLevel: 'M', color: { dark: '#ffffffff', light: '#00000000' } }),
    loadSvg(personSvg, '#ffffff'),
    loadSvg(personSvg, '#8f8f8f'),
    loadSvg(bill100Svg, '#8f8f8f'),
    loadSvg(pinSvg, '#ffffff'),
    loadSvg(MAPS_PIN),
  ])
  const qr = await loadImage(qrUrl)

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.textBaseline = 'alphabetic'

  // Measure the title first: the card grows with it.
  ctx.font = `700 84px ${SERIF}`
  spacing(ctx, 3)
  const titleLines = wrap(ctx, game.title, CARD_W - PAD * 2).slice(0, 3)
  const cardH = 1560 + (titleLines.length - 1) * 104
  const top = Math.round((H - cardH) / 2)
  const L = CARD_X + PAD
  const R = CARD_X + CARD_W - PAD

  // background + card
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, W, H)
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.45)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 16
  ctx.fillStyle = CARD
  roundRect(ctx, CARD_X, top, CARD_W, cardH, 28)
  ctx.fill()
  ctx.restore()

  const label = (text: string, y: number) => {
    ctx.fillStyle = '#fff'
    ctx.font = `700 30px ${SANS}`
    spacing(ctx, 3)
    ctx.textAlign = 'left'
    ctx.fillText(text, L, y)
  }
  const bigValue = (num: string | null, unit: string, y: number) => {
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'left'
    if (num === null) {
      ctx.font = `700 64px ${SANS}`
      spacing(ctx, 6)
      ctx.fillText(unit, L, y)
      return
    }
    ctx.font = `400 120px ${NUM}`
    spacing(ctx, -1)
    ctx.fillText(num, L - 4, y)
    const w = ctx.measureText(num).width
    ctx.font = `700 32px ${SANS}`
    spacing(ctx, 2)
    ctx.fillText(unit, L + w + 6, y)
  }

  let y = top + 110
  // 人數限制
  label('人數限制', y)
  bigValue(limited ? String(game.capacity) : null, limited ? '人' : '不限', y + 140)
  const seats = limited ? game.capacity : Math.max(joined, 10)
  const empty = Math.max(0, seats - joined)
  const small = seats > 10
  const sw = small ? 22 : 30
  const sh = small ? 43 : 58
  const gap = small ? 6 : 9
  const perRow = small ? 15 : 10
  const rows = Math.ceil(seats / perRow)
  for (let i = 0; i < seats; i++) {
    const row = Math.floor(i / perRow)
    const inRow = Math.min(perRow, seats - row * perRow)
    const col = i - row * perRow
    const x = R - inRow * (sw + gap) + gap + col * (sw + gap)
    ctx.drawImage(i < empty ? seatOff : seatOn, x, y + 40 + row * (sh + 10), sw, sh)
  }
  ctx.fillStyle = '#9b9b9b'
  ctx.font = `700 26px ${SANS}`
  spacing(ctx, 3)
  ctx.textAlign = 'right'
  ctx.fillText(`${joined}人已加入`, R, y + 40 + rows * (sh + 10) + 30)

  // 收取費用
  y += 290
  label('收取費用', y)
  bigValue(game.fee > 0 ? String(game.fee) : null, game.fee > 0 ? '元 / 人' : '免費', y + 140)
  const bills = game.fee >= 100 ? Math.min(5, Math.floor(game.fee / 100)) : 0
  for (let i = 0; i < bills; i++) ctx.drawImage(bill, R - (bills - i) * 106 + 16, y + 74, 90, 54)

  // 競技強度
  y += 290
  label('競技強度', y)
  ctx.font = `700 30px ${SANS}`
  spacing(ctx, 2)
  const zh = INTENSITY_LABEL[game.intensity]
  const zhW = ctx.measureText(zh).width
  ctx.font = `400 28px ${SANS}`
  spacing(ctx, 0)
  const en = INTENSITY_EN[game.intensity]
  const tagW = zhW + ctx.measureText(en).width + 64
  ctx.fillStyle = INTENSITY_BG[game.intensity]
  ctx.fillRect(L, y + 34, tagW, 72)
  ctx.fillStyle = INTENSITY_FG[game.intensity]
  ctx.textAlign = 'left'
  ctx.font = `700 30px ${SANS}`
  spacing(ctx, 2)
  ctx.fillText(zh, L + 24, y + 81)
  ctx.font = `400 28px ${SANS}`
  spacing(ctx, 0)
  ctx.fillText(en, L + 24 + zhW + 16, y + 81)

  // title
  y += 300
  ctx.fillStyle = '#fff'
  ctx.font = `700 84px ${SERIF}`
  spacing(ctx, 3)
  titleLines.forEach((line, i) => ctx.fillText(line, L, y + i * 104))
  y += (titleLines.length - 1) * 104

  // when / where, behind a white bar
  y += 70
  ctx.fillStyle = '#fff'
  ctx.fillRect(L, y, 12, 170)
  ctx.font = `700 38px ${SANS}`
  spacing(ctx, 3)
  ctx.fillText(when, L + 40, y + 56)
  ctx.drawImage(pin, L + 40, y + 108, 22, 35)
  ctx.font = `700 32px ${SANS}`
  spacing(ctx, 2)
  ctx.fillText(court.name, L + 76, y + 138)
  const nameW = ctx.measureText(court.name).width
  ctx.drawImage(mapsPin, L + 76 + nameW + 14, y + 104, 30, 43)

  // foot: HOOPERALLY. and the QR box where the host would be
  const boxW = 360
  const boxH = 230
  const boxX = R - boxW
  const boxY = top + cardH - PAD + 10 - boxH
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.5)'
  ctx.shadowBlur = 24
  ctx.shadowOffsetY = 10
  const glass = ctx.createLinearGradient(boxX, boxY, boxX + boxW, boxY + boxH)
  glass.addColorStop(0, '#2a2a2a')
  glass.addColorStop(0.45, '#1a1a1a')
  glass.addColorStop(1, '#202020')
  ctx.fillStyle = glass
  roundRect(ctx, boxX, boxY, boxW, boxH, 26)
  ctx.fill()
  ctx.restore()
  const rim = ctx.createLinearGradient(boxX, boxY, boxX + boxW, boxY + boxH)
  rim.addColorStop(0, 'rgba(255,255,255,.75)')
  rim.addColorStop(0.5, 'rgba(255,255,255,.25)')
  rim.addColorStop(1, 'rgba(255,255,255,.45)')
  ctx.strokeStyle = rim
  ctx.lineWidth = 2.5
  roundRect(ctx, boxX, boxY, boxW, boxH, 26)
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.font = `400 26px ${DISPLAY}`
  spacing(ctx, 3)
  ctx.fillText('UP', boxX + 40, boxY + boxH / 2 - 8)
  ctx.fillText('NEXT', boxX + 40, boxY + boxH / 2 + 36)
  ctx.drawImage(qr, boxX + boxW - 40 - 160, boxY + (boxH - 160) / 2, 160, 160)

  ctx.fillStyle = '#8c8c8c'
  ctx.font = `400 34px ${DISPLAY}`
  spacing(ctx, 5)
  ctx.fillText('HOOPERALLY.', L, top + cardH - PAD - 30)

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'))
}
