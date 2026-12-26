import QRCode from 'qrcode'
import courtImg from '../assets/court.webp'
import dbjSvg from '../assets/DBJ.svg?raw'
import { DBJ_ASPECT, DBJ_STORY_H } from './brand'
import { COURTS, COURT_W, loadImage, loadSvg, roundRect, spacing, tintCourt } from './profileStory'

/**
 * 精華 → 限時動態: the sideways clip doesn't fit an upright story, so it goes into one, 1080 × 1920, in
 * the app's story look: the dark red with faint courts, the game's name and the two teams above the
 * clip, YOU. UP NEXT. · HOOPERALLY. | joji and hooperally.com under it.
 * This draws that backdrop with a clear, round-cornered hole (and its shadow) where the clip goes;
 * the app lays the clip under it frame by frame (GameClip.swift, story).
 */

export const STORY_W = 1080
export const STORY_H = 1920
/** where the clip goes: 16:9, as 賽事錄影 records (FRAME 1920 × 1080) */
export const STORY_VIDEO = { x: 36, y: 650, w: 1008, h: 567 }
const RADIUS = 28

const BG = '#641919'
const SANS = `'Chiron Hei HK', 'PingFang TC', 'Noto Sans TC', sans-serif`
const DISPLAY = `'Dela Gothic One', ${SANS}`
/** Chinese (or Japanese / Korean): set in Chiron, never in Dela */
const CJK = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/

export interface StoryNames {
  /** the SCOREBUG's 比賽名稱: '' for none */
  game: string
  away: string
  home: string
}

/** A line centred at y, in Dela (or Chiron if it has Chinese), shrunk to fit `max`. */
function line(ctx: CanvasRenderingContext2D, text: string, y: number, size: number, max: number, gap: number) {
  const cjk = CJK.test(text)
  const font = (px: number) => (cjk ? `700 ${px}px ${SANS}` : `400 ${px}px ${DISPLAY}`)
  let px = size
  ctx.font = font(px)
  spacing(ctx, gap)
  while (px > size * 0.5 && ctx.measureText(text).width > max) {
    px -= 2
    ctx.font = font(px)
  }
  ctx.fillText(text, STORY_W / 2, y)
}

/** The backdrop as a PNG, base64 (what the app takes). */
export async function renderHighlightBackdrop(names: StoryNames): Promise<string> {
  const game = names.game.trim().toUpperCase()
  const away = (names.away.trim() || 'AWAY').toUpperCase()
  const home = (names.home.trim() || 'HOME').toUpperCase()
  const teams = `${away}  VS  ${home}`
  await Promise.all([
    document.fonts.load(`400 30px ${DISPLAY}`, `${game}${teams}YOU.UPNEXTHOOPERALLY`),
    document.fonts.load(`700 30px ${SANS}`, `${game}${teams}hooperally.com`),
  ]).catch(() => {})

  const [court, dbj, site] = await Promise.all([
    loadImage(courtImg).then(tintCourt, () => null),
    loadSvg(dbjSvg),
    QRCode.toDataURL('https://hooperally.com', { margin: 0, width: 336, errorCorrectionLevel: 'M', color: { dark: '#ffffffff', light: '#00000000' } })
      .then((u) => loadImage(u))
      .catch(() => null),
  ])

  const c = document.createElement('canvas')
  c.width = STORY_W
  c.height = STORY_H
  const ctx = c.getContext('2d')!
  ctx.textBaseline = 'alphabetic'

  ctx.fillStyle = BG
  ctx.fillRect(0, 0, STORY_W, STORY_H)
  if (court) {
    ctx.globalAlpha = 0.38
    const ch = COURT_W * (court.height / court.width)
    for (const [x, y] of COURTS) ctx.drawImage(court, x, y, COURT_W, ch)
    ctx.globalAlpha = 1
  }

  // the game's name, then the two teams, above the clip
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  if (game) {
    ctx.globalAlpha = 0.75
    line(ctx, game, 470, 34, 960, 7)
    ctx.globalAlpha = 1
  }
  line(ctx, teams, game ? 572 : 540, 66, 980, 4)

  // the clip's shadow, then the hole it shows through
  const { x, y, w, h } = STORY_VIDEO
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.5)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 16
  ctx.fillStyle = '#000'
  roundRect(ctx, x, y, w, h, RADIUS)
  ctx.fill()
  ctx.restore()
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  roundRect(ctx, x, y, w, h, RADIUS)
  ctx.fill()
  ctx.restore()

  // under it all: YOU. UP NEXT.    HOOPERALLY. | joji  (same place as the other stories)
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
  ctx.font = `700 26px ${SANS}`
  spacing(ctx, 0)
  ctx.fillText('hooperally.com', 68, 1788)
  if (site) {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(site, 1023 - 84, 1726, 84, 84)
  }

  return c.toDataURL('image/png').split(',')[1] ?? ''
}
