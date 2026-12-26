import QRCode from 'qrcode'
import courtImg from '../assets/court.webp'
import dbjSvg from '../assets/DBJ.svg?raw'
import pinSvg from '../assets/icons/pin.svg?raw'
import type { Gender, User } from '../types'
import { INTENSITY_EN } from './utils'
import { profileUrl } from './returnTo'
import { DBJ_ASPECT, DBJ_STORY_H } from './brand'
import { finishStory, layerLike } from './storyLayers'

/**
 * 分享檔案 → 限時動態: the HOOPER PROFILE card drawn as a 1080 × 1920 Instagram story, on the dark red
 * with faint courts behind it, the QR code of the profile link in the card's top-right corner,
 * and "YOU. UP NEXT. · HOOPERALLY. | joji" at the bottom (like the game story).
 * Drawn on a canvas so it looks the same on every phone.
 */

const W = 1080
const H = 1920
const BG = '#641919'
const CARD = '#161616'

const CARD_X = 50
const CARD_W = 980
const CARD_TOP = 592
const CARD_BOTTOM = 1207 // the dark part
const STRIP_BOTTOM = 1282 // the white strip of basic info under it

const SANS = `'Chiron Hei HK', 'PingFang TC', 'Noto Sans TC', sans-serif`
const DISPLAY = `'Dela Gothic One', ${SANS}`
const NUM = `'Helvetica Neue', Helvetica, Roboto, Arial, ${SANS}`

const GENDER_EN: Record<Gender, string> = { male: 'Men', female: 'Women', other: 'Other' }
const INTENSITY_COLOR = { high: '#ff3b1f', mid: '#c98200', low: '#2b8a9c' } as const

/** Where the faint courts sit (x, y of the top-left corner, at 305px wide). Some are hidden behind the card. */
export const COURTS: [number, number][] = [
  [-20, 30], [770, 10], [398, 200], [-5, 375], [790, 360], [560, 545],
  [-30, 770], [1000, 760], [1000, 1030], [-40, 1130], [420, 1235], [0, 1400], [710, 1400],
]
export const COURT_W = 305

// the QR box in the card's top-right corner, level with the name
const QR_X = 818
const QR_Y = 670
const QR_W = 178
const QR_H = 168
const QR_SIZE = 110

export interface ProfileStats {
  friends: number
  games: number
  wins: number
  losses: number
}

export function loadImage(src: string, cors = false): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (cors) {
      img.crossOrigin = 'anonymous'
      img.referrerPolicy = 'no-referrer'
    }
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

export function loadSvg(svg: string, color?: string): Promise<HTMLImageElement> {
  const src = color ? svg.replace(/fill="white"/g, `fill="${color}"`).replace(/\sfill-opacity="[^"]*"/g, '') : svg
  return loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src))
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export function spacing(ctx: CanvasRenderingContext2D, px: number) {
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`
}

/** Cut `text` with … so it fits `max` px in the current font. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t && ctx.measureText(t + '…').width > max) t = [...t].slice(0, -1).join('')
  return t + '…'
}

/** The court drawing as faint light lines (the black lines become the alpha of a light colour). */
export function tintCourt(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  const x = c.getContext('2d')!
  x.drawImage(img, 0, 0)
  const data = x.getImageData(0, 0, c.width, c.height)
  const p = data.data
  for (let i = 0; i < p.length; i += 4) {
    const dark = 255 - (p[i] + p[i + 1] + p[i + 2]) / 3 // black line → 255, white or empty → 0
    p[i + 3] = (p[i + 3] * dark) / 255
    p[i] = 255
    p[i + 1] = 214
    p[i + 2] = 214
  }
  x.putImageData(data, 0, 0)
  return c
}

export async function renderProfileStory(user: User, stats: ProfileStats, location?: string): Promise<File> {
  const handle = user.handle ? `@${user.handle}` : ''
  const strip = user.showBasicInfo
    ? [
        GENDER_EN[user.gender],
        `${user.height || '—'}cm, ${user.weight || '—'}kg`,
        user.positions.length ? user.positions.join(', ') : '—',
        INTENSITY_EN[user.intensity],
      ]
    : null

  // The fonts are split by unicode range: ask for exactly the characters we draw.
  const zh = `好友總約局數勝場/敗場${user.displayName}${handle}${location ?? ''}`
  await Promise.all([
    document.fonts.load(`700 30px ${SANS}`, zh + 'hooperally.com'),
    document.fonts.load(`500 30px ${SANS}`, zh),
    document.fonts.load(`400 30px ${DISPLAY}`, `HOOPERPROFILEYOU.UPNEXTALLY${strip?.join('') ?? ''}`),
  ]).catch(() => {})

  const [court, pin, dbj, avatar, qr] = await Promise.all([
    loadImage(courtImg).then(tintCourt, () => null),
    loadSvg(pinSvg, '#8f8f8f'),
    loadSvg(dbjSvg),
    // The photo must allow cross-origin use, or the canvas could not be saved: without it, the initial.
    user.avatarUrl ? loadImage(user.avatarUrl, true).catch(() => null) : Promise.resolve(null),
    QRCode.toDataURL(profileUrl(user.id), { margin: 0, width: 400, errorCorrectionLevel: 'M', color: { dark: '#ffffffff', light: '#00000000' } }).then((u) => loadImage(u)),
  ])

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  // two layers (storyLayers.ts): `canvas` the red backdrop with its courts and what's under the card,
  // `cardCanvas` HOOPER PROFILE and the card, which move together as the sticker
  const backdrop = canvas.getContext('2d')!
  backdrop.textBaseline = 'alphabetic'
  const cardCanvas = layerLike(canvas)
  const cardCtx = cardCanvas.getContext('2d')!
  cardCtx.textBaseline = 'alphabetic'
  let ctx = backdrop

  // background + faint courts
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, W, H)
  if (court) {
    ctx.globalAlpha = 0.38
    const ch = COURT_W * (court.height / court.width)
    for (const [x, y] of COURTS) ctx.drawImage(court, x, y, COURT_W, ch)
    ctx.globalAlpha = 1
  }

  // HOOPER PROFILE
  ctx = cardCtx
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.font = `400 34px ${DISPLAY}`
  spacing(ctx, 7)
  ctx.fillText('HOOPER PROFILE', W / 2 + 4, 485)

  // the white strip first, then the dark card over its top
  const bottom = strip ? STRIP_BOTTOM : CARD_BOTTOM
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.45)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 16
  ctx.fillStyle = strip ? '#fff' : CARD
  roundRect(ctx, CARD_X, CARD_TOP, CARD_W, bottom - CARD_TOP, 32)
  ctx.fill()
  ctx.restore()
  if (strip) {
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,.35)'
    ctx.shadowBlur = 14
    ctx.shadowOffsetY = 6
    ctx.fillStyle = CARD
    roundRect(ctx, CARD_X, CARD_TOP, CARD_W, CARD_BOTTOM - CARD_TOP, 32)
    ctx.fill()
    ctx.restore()
  }

  // avatar
  const ax = 230
  const ay = 776
  const ar = 135
  ctx.save()
  ctx.beginPath()
  ctx.arc(ax, ay, ar, 0, Math.PI * 2)
  ctx.clip()
  if (avatar) {
    // cover: crop the middle square
    const s = Math.min(avatar.naturalWidth, avatar.naturalHeight)
    ctx.drawImage(avatar, (avatar.naturalWidth - s) / 2, (avatar.naturalHeight - s) / 2, s, s, ax - ar, ay - ar, ar * 2, ar * 2)
  } else {
    const g = ctx.createLinearGradient(ax - ar, ay - ar, ax + ar, ay + ar)
    g.addColorStop(0, `hsl(${user.avatarHue} 70% 58%)`)
    g.addColorStop(1, `hsl(${(user.avatarHue + 40) % 360} 65% 38%)`)
    ctx.fillStyle = g
    ctx.fillRect(ax - ar, ay - ar, ar * 2, ar * 2)
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.font = `700 114px ${SANS}`
    spacing(ctx, 0)
    ctx.fillText([...user.displayName][0] ?? '?', ax, ay + 40)
  }
  ctx.restore()

  // the profile link's QR code: white on a dark glass box with a light rim (like the game story's UP NEXT box)
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.6)'
  ctx.shadowOffsetX = 6
  ctx.shadowOffsetY = 6
  const glass = ctx.createLinearGradient(QR_X, QR_Y, QR_X + QR_W, QR_Y + QR_H)
  glass.addColorStop(0, '#262626')
  glass.addColorStop(0.45, '#181818')
  glass.addColorStop(1, '#1e1e1e')
  ctx.fillStyle = glass
  roundRect(ctx, QR_X, QR_Y, QR_W, QR_H, 24)
  ctx.fill()
  ctx.restore()
  const rim = ctx.createLinearGradient(QR_X, QR_Y, QR_X + QR_W, QR_Y + QR_H)
  rim.addColorStop(0, 'rgba(255,255,255,.7)')
  rim.addColorStop(0.5, 'rgba(255,255,255,.3)')
  rim.addColorStop(1, 'rgba(255,255,255,.55)')
  ctx.strokeStyle = rim
  ctx.lineWidth = 2.5
  roundRect(ctx, QR_X, QR_Y, QR_W, QR_H, 24)
  ctx.stroke()
  ctx.drawImage(qr, QR_X + (QR_W - QR_SIZE) / 2, QR_Y + (QR_H - QR_SIZE) / 2, QR_SIZE, QR_SIZE)

  // name, handle, home area
  const tx = 410
  const maxW = CARD_X + CARD_W - 50 - tx
  const nameW = QR_X - 30 - tx // the name and handle stop short of the QR box
  ctx.textAlign = 'left'
  ctx.fillStyle = '#fff'
  let nameSize = 64
  ctx.font = `700 ${nameSize}px ${SANS}`
  spacing(ctx, 4)
  while (nameSize > 44 && ctx.measureText(user.displayName).width > nameW) {
    nameSize -= 4
    ctx.font = `700 ${nameSize}px ${SANS}`
  }
  ctx.fillText(fit(ctx, user.displayName, nameW), tx, 735)
  ctx.fillStyle = 'rgba(255,255,255,.5)'
  ctx.font = `500 36px ${SANS}`
  spacing(ctx, 0.5)
  if (handle) ctx.fillText(fit(ctx, handle, nameW), tx - 4, 818)
  if (location) {
    ctx.drawImage(pin, tx - 4, 843, 25, 38)
    ctx.fillStyle = 'rgba(255,255,255,.7)'
    ctx.font = `500 34px ${SANS}`
    ctx.fillText(fit(ctx, location, maxW - 40), tx + 36, 876)
  }

  // 好友 | 總約局數 | 勝場/敗場
  const cols: [string, string][] = [
    ['好友', String(stats.friends)],
    ['總約局數', String(stats.games)],
    ['勝場/敗場', `${stats.wins}/${stats.losses}`],
  ]
  const colX = [CARD_X, 347, 677, CARD_X + CARD_W]
  cols.forEach(([label, value], i) => {
    const left = colX[i] + (i ? 37 : 32)
    const right = colX[i + 1] - (i < 2 ? 69 : 70)
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'left'
    ctx.font = `700 32px ${SANS}`
    spacing(ctx, 1.5)
    ctx.fillText(label, left, 1023)
    ctx.textAlign = 'right'
    let size = 90
    ctx.font = `300 ${size}px ${NUM}`
    spacing(ctx, -2)
    while (size > 50 && ctx.measureText(value).width > right - left) {
      size -= 6
      ctx.font = `300 ${size}px ${NUM}`
    }
    ctx.fillText(value, right, 1137)
  })
  ctx.fillStyle = 'rgba(255,255,255,.55)'
  ctx.fillRect(345, 1008, 5, 134)
  ctx.fillRect(675, 1008, 5, 134)

  // the white strip: Men · 181cm, 65kg · F, C · HI-Intensity, spread across
  if (strip) {
    ctx.textAlign = 'left'
    let size = 34
    const left = 94
    const right = 982
    const widths = () => strip.map((s) => ctx.measureText(s).width)
    ctx.font = `400 ${size}px ${DISPLAY}`
    spacing(ctx, 0)
    while (size > 22 && widths().reduce((a, b) => a + b, 0) > right - left - 3 * 30) {
      size -= 2
      ctx.font = `400 ${size}px ${DISPLAY}`
    }
    const ws = widths()
    const gap = (right - left - ws.reduce((a, b) => a + b, 0)) / 3
    let x = left
    strip.forEach((s, i) => {
      ctx.fillStyle = i === 3 ? INTENSITY_COLOR[user.intensity] : '#161616'
      ctx.fillText(s, x, 1262)
      x += ws[i] + gap
    })
  }

  // under it all: YOU. UP NEXT.    HOOPERALLY. | joji  (same place as the game story)
  ctx = backdrop
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'left'
  ctx.font = `400 32px ${DISPLAY}`
  spacing(ctx, 5)
  ctx.fillText('YOU. UP NEXT.', 66, 1704)
  ctx.font = `400 19px ${DISPLAY}`
  spacing(ctx, 3)
  ctx.textAlign = 'right'
  ctx.fillText('HOOPERALLY.', 830, 1703)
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

  // the sticker: HOOPER PROFILE down to the card's bottom, with room for its shadow (blur 40, 16 down)
  const top = 430
  return finishStory(canvas, cardCanvas, { x: CARD_X - 44, y: top, w: CARD_W + 88, h: bottom - top + 60 }, `hooperally-${user.handle || user.id}.png`)
}
