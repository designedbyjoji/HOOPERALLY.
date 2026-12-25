import modelPhoto from '../assets/Model.png'
import modelAvatar from '../assets/model-portrait.png'
import wordmarkSvg from '../assets/HOOPERALLY..svg?raw'
import dbjSvg from '../assets/DBJ.svg?raw'
import courtBlack from '../assets/court-black.jpg'
import QRCode from 'qrcode'
import type { CropView } from '../components/AvatarCropper'
import { DBJ_ASPECT, DBJ_STORY_H } from './brand'
import { finishStory, layerLike } from './storyLayers'

/**
 * 球員卡生成器 (HOOPER CARD): the card's data, where it is kept, and how both sides are drawn.
 *
 * Everything stays on this device: the card (photos included) is kept in the browser's IndexedDB and is
 * never sent to the server. The page shows the card by drawing it on a canvas, the same drawing that
 * 儲存卡片 saves, so what you see is exactly the image you get.
 *
 * Layout is in card units, 500 × 700 (2.5 × 3.5 in, a trading card), measured off the Figma mock.
 */

export const CARD_W = 500
export const CARD_H = 700

export interface CardStats {
  season: string
  team: string
  g: string
  fg: string
  ft: string
  tpm: string
  ppg: string
  apg: string
  stl: string
  blk: string
  pts: string
}

/** the front's design: 經典 (the original card), 簽名卡 (a prism-foil autograph card) or 球衣碎片卡 (a jersey-swatch card) */
export type CardTemplate = 'classic' | 'auto' | 'patch'

export const TEMPLATES: { id: CardTemplate; name: string }[] = [
  { id: 'classic', name: '經典' },
  { id: 'auto', name: '簽名卡' },
  { id: 'patch', name: '球衣碎片卡' },
]

export interface CardData {
  template: CardTemplate
  /** on the front split into lines at the spaces (two at most) */
  name: string
  number: string
  team: string
  /** 主色 (front name plate, back header), 副色 (frame on both sides), 第三色 (the text on 主色: name, number, team) */
  colors: [string, string, string]
  bio: string
  stats: CardStats
  /** data URLs; null = the sample's picture, '' = none */
  photo: string | null
  portrait: string | null
  logo: string | null
  /** 簽名卡's signature: black strokes on transparent (tinted when drawn); null = the sample's, '' = none */
  signature: string | null
  /** 球衣碎片卡's swatch: a close-up of the jersey's fabric; null = woven in the team colours */
  patch: string | null
  /**
   * each uploaded picture's original (downsized) and where it was placed in the crop window,
   * so 調整 can move it again later instead of re-cropping the already-cropped picture
   */
  crops?: Partial<Record<PhotoSlot, { src: string; view?: CropView }>>
  /** has agreed that the photos are of themselves or used with consent */
  consent: boolean
}

export type PhotoSlot = 'photo' | 'portrait' | 'logo' | 'patch'

export const STAT_COLUMNS: { key: keyof CardStats; label: string; hint: string }[] = [
  { key: 'season', label: 'SEASON', hint: '球季' },
  { key: 'team', label: 'TEAM', hint: '球隊' },
  { key: 'g', label: 'G', hint: '出賽' },
  { key: 'fg', label: 'FG%', hint: '命中率' },
  { key: 'ft', label: 'FT%', hint: '罰球' },
  { key: 'tpm', label: '3PM', hint: '三分進球' },
  { key: 'ppg', label: 'PPG', hint: '場均得分' },
  { key: 'apg', label: 'APG', hint: '場均助攻' },
  { key: 'stl', label: 'STL', hint: '抄截' },
  { key: 'blk', label: 'BLK', hint: '阻攻' },
  { key: 'pts', label: 'PTS', hint: '總得分' },
]

/** HOOPERALLY.'s own colours: the dark red, the gold accent, the warm white text */
export const BRAND_COLORS: [string, string, string] = ['#641919', '#f2ae3d', '#f6f3ee']

export const COLOR_PRESETS: { name: string; colors: [string, string, string] }[] = [
  { name: 'HOOPERALLY.', colors: BRAND_COLORS },
  { name: '海軍金', colors: ['#0b1f3f', '#f2ac3c', '#ffffff'] },
  { name: '紫金', colors: ['#4b2283', '#f5c242', '#ffffff'] },
  { name: '紅黑', colors: ['#b3122e', '#161616', '#ffffff'] },
  { name: '翠綠', colors: ['#0d6b3c', '#d9d9d9', '#ffffff'] },
  { name: '藍橘', colors: ['#1d428a', '#f47a20', '#ffffff'] },
]

export const SAMPLE: CardData = {
  template: 'classic',
  name: 'Hooper George',
  number: '23',
  team: 'HOOPERALLY. HOOPERS',
  colors: BRAND_COLORS,
  bio:
    '身穿 23 號戰袍的 Hooper George，是球場上令所有對手頭痛的「攻防一體型」頂級側翼。他在進攻端擁有極為純熟的無球跑動意識，總能精準判讀防守陣型的輪轉空隙，利用底線反跑與弱側邊掩護清出投籃空間；一旦在外線獲得半步空檔，便能以極快的出手速度命中冷血三分。\n\n' +
    '除了致命的外線火力，George 更是團隊攻勢的潤滑劑。他不盲目黏球單打，而是擅長透過一次運球切入吸引包夾後，迅速分球給空切的隊友，帶動整支球隊的進攻流暢度。在防守端，憑藉著出色的橫移速度與強悍的身體對抗性，他能夠從一號位一路換防到四號位，屢屢在比賽最後兩分鐘的關鍵回合完成抄截或封阻，用最紮實的表現主宰勝負。',
  stats: { season: '2026-27', team: 'HOOPERS', g: '60', fg: '48.6', ft: '86.4', tpm: '172', ppg: '21.5', apg: '4.8', stl: '1.6', blk: '0.8', pts: '1376' },
  photo: null,
  portrait: null,
  logo: null,
  signature: null,
  patch: null,
  consent: false,
}

/** the slots a photo is cropped to: width / height */
export const PHOTO_SLOT = { x: 30, y: 15, w: 440, h: 648 }
export const PORTRAIT_SLOT = { x: 43, y: 39, w: 92, h: 130 }
export const PHOTO_ASPECT = PHOTO_SLOT.w / PHOTO_SLOT.h
export const PORTRAIT_ASPECT = PORTRAIT_SLOT.w / PORTRAIT_SLOT.h
/** 球衣碎片卡's swatch window */
export const PATCH_SLOT = { x: 292, y: 400, w: 144, h: 168 }
export const PATCH_ASPECT = PATCH_SLOT.w / PATCH_SLOT.h

/* ---------- storage (IndexedDB: photos are too big for localStorage) ---------- */

const DB = 'hooperally-card'
const STORE = 'card'
let opening: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    // v2 had a 'shelf' store (球員卡收藏 kept on the device, before it moved to the account): dropped in v3
    const req = indexedDB.open(DB, 3)
    req.onupgradeneeded = () => {
      const d = req.result
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE)
      if (d.objectStoreNames.contains('shelf')) d.deleteObjectStore('shelf')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }).catch((e) => {
    opening = null
    throw e
  })
  return opening
}

export async function loadCard(): Promise<CardData> {
  try {
    const d = await db()
    const saved = await new Promise<Partial<CardData> | undefined>((resolve, reject) => {
      const req = d.transaction(STORE, 'readonly').objectStore(STORE).get('card')
      req.onsuccess = () => resolve(req.result as Partial<CardData> | undefined)
      req.onerror = () => reject(req.error)
    })
    if (saved) return { ...SAMPLE, ...saved, stats: { ...SAMPLE.stats, ...saved.stats } }
  } catch {
    /* private mode or blocked storage: start from the sample */
  }
  return SAMPLE
}

export async function saveCard(card: CardData): Promise<void> {
  const d = await db()
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(card, 'card')
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}

/* ---------- 球員卡收藏 ---------- */

/** Cards one player can keep (the server checks too, api/action.ts MAX_CARDS): ~250 KB each, ~7.5 MB at most. */
export const MAX_CARDS = 30

/**
 * The finished card's two sides as JPEGs for 球員卡收藏 (1000 × 1400): only these are uploaded to the
 * account, never the photos or signature they were drawn from.
 */
export async function cardPictures(card: CardData, a: CardAssets): Promise<{ front: string; back: string }> {
  await loadCardFonts(card)
  const picture = (side: 'front' | 'back') => {
    const c = document.createElement('canvas')
    renderSide(c, side, card, a, 2)
    return c.toDataURL('image/jpeg', 0.86)
  }
  return { front: picture('front'), back: picture('back') }
}

/** Forget the card and its photos (back to the sample). */
export async function clearCard(): Promise<void> {
  const d = await db()
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete('card')
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}

/** A team logo as picked: shrunk to at most 600 px, kept as PNG so a see-through background stays so. */
export function readLogo(file: File): Promise<string> {
  return readPicture(file, 600, true)
}

/**
 * An uploaded picture, its longest side at most `max` pixels: kept as the original a photo is
 * cropped from, so it can be adjusted again. PNG when it has see-through parts (or `png`), else JPEG.
 */
export async function readPicture(file: File, max = 2400, png = false): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * k))
    c.height = Math.max(1, Math.round(img.naturalHeight * k))
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, c.width, c.height)
    return png || seeThrough(img) ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.92)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/* ---------- pictures ---------- */

export interface CardAssets {
  photo: HTMLImageElement | null
  portrait: HTMLImageElement | null
  logo: HTMLImageElement | null
  /** the sample photo is a full cut-out picture, placed by hand instead of filling the slot */
  samplePhoto: boolean
  /** the photo has see-through parts (a cut-out): on 簽名卡 the player may rise out of the frame */
  photoCutout: boolean
  signature: HTMLImageElement | null
  patch: HTMLImageElement | null
  wordmark: HTMLImageElement | null
  credit: HTMLImageElement | null
}

const cache = new Map<string, Promise<HTMLImageElement | null>>()

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

function cached(src: string): Promise<HTMLImageElement | null> {
  let p = cache.get(src)
  if (!p) {
    p = loadImage(src).catch(() => null)
    cache.set(src, p)
    // a card's own photos change as they're edited: don't keep every old one in memory
    if (src.startsWith('data:image/') && !src.startsWith('data:image/svg')) {
      for (const k of cache.keys()) {
        if (cache.size <= 12) break
        if (k !== src && k.startsWith('data:image/') && !k.startsWith('data:image/svg')) cache.delete(k)
      }
    }
  }
  return p
}

const svgUrl = (svg: string, color: string) =>
  'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/fill="white"/g, `fill="${color}"`))

const pick = (v: string | null, sample: string) => (v === null ? sample : v)

/** the sample card's pictures, used while a slot is still null */
export const SAMPLE_PICS = { photo: modelPhoto, portrait: modelAvatar, logo: '/icon-192.png' }

/** the sample's autograph: a quick "Hooper George" scrawl */
export const SAMPLE_SIGNATURE_URL =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="210" viewBox="0 0 600 210" fill="none" stroke="#000" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">
<path d="M70 40c-6 40-14 90-22 140M48 112c40-14 80-22 112-24M150 30c-4 50-10 100-16 150"/>
<path d="M150 150c18-30 40-44 54-36s-4 40-22 40-14-24 10-30c26-6 44 6 58 0 18-8 28-26 22-30s-22 14-18 34 26 22 44 6"/>
<path d="M330 70c-30-12-64 8-70 44-6 38 24 62 58 44 22-12 30-34 22-46-6-10-26-2-30 14"/>
<path d="M372 140c10-20 28-30 40-24s-6 30-22 30-6-22 16-26c22-4 40 8 60-4 14-8 20-24 14-26s-14 20-4 34 30 6 46-14 22-12 30 2"/>
<path d="M60 190c120-22 300-30 500-40"/>
</svg>`)

/** any see-through pixel (sampled small): cut-out photos are PNGs with a transparent background */
const alphaCache = new WeakMap<HTMLImageElement, boolean>()
function seeThrough(img: HTMLImageElement): boolean {
  let v = alphaCache.get(img)
  if (v === undefined) {
    const c = document.createElement('canvas')
    c.width = c.height = 48
    const x = c.getContext('2d', { willReadFrequently: true })!
    x.drawImage(img, 0, 0, 48, 48)
    const d = x.getImageData(0, 0, 48, 48).data
    v = false
    for (let i = 3; i < d.length; i += 4) if (d[i] < 240) { v = true; break }
    alphaCache.set(img, v)
  }
  return v
}

export async function loadAssets(card: CardData): Promise<CardAssets> {
  const photo = pick(card.photo, SAMPLE_PICS.photo)
  const portrait = pick(card.portrait, SAMPLE_PICS.portrait)
  const logo = pick(card.logo, SAMPLE_PICS.logo)
  const signature = pick(card.signature, SAMPLE_SIGNATURE_URL)
  const [p, pt, l, sig, patch, wordmark, credit] = await Promise.all([
    photo ? cached(photo) : null,
    portrait ? cached(portrait) : null,
    logo ? cached(logo) : null,
    signature ? cached(signature) : null,
    card.patch ? cached(card.patch) : null,
    cached(svgUrl(wordmarkSvg, '#161616')),
    cached(svgUrl(dbjSvg, '#161616')),
  ])
  return {
    photo: p, portrait: pt, logo: l, signature: sig, patch, wordmark, credit,
    samplePhoto: card.photo === null,
    photoCutout: !!p && seeThrough(p),
  }
}

/* ---------- fonts ---------- */

const SANS = `'Chiron Hei HK', 'PingFang TC', 'Noto Sans TC', sans-serif`
const DISPLAY = `'Dela Gothic One', ${SANS}`
const NUM = `'Helvetica Neue', Helvetica, Roboto, Arial, ${SANS}`
const COPYRIGHT = '© 2026 Designed by Joji. All Rights Reserved.'

/** The fonts are split by unicode range: load exactly the characters this card draws. */
export function loadCardFonts(card: CardData): Promise<unknown> {
  if (!document.fonts?.load) return Promise.resolve()
  const name = displayName(card.name)
  const text = card.bio + card.team + card.stats.team + COPYRIGHT
  return Promise.all([
    document.fonts.load(`400 30px ${DISPLAY}`, (name + card.team.toUpperCase()) || 'A'),
    document.fonts.load(`500 14px ${SANS}`, text),
    document.fonts.load(`700 14px ${SANS}`, text),
    document.fonts.load(`900 30px ${SANS}`, name || 'A'),
  ]).catch(() => undefined)
}

/* ---------- drawing ---------- */

type Ctx = CanvasRenderingContext2D

const displayName = (s: string) => s.trim().replace(/\s+/g, ' ').toUpperCase()

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function spacing(ctx: Ctx, px: number) {
  if ('letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = `${px}px`
}

/** The largest size from `max` down to `min` at which `text` fits `width`. */
function fitSize(ctx: Ctx, text: string, font: (size: number) => string, max: number, min: number, width: number, track = 0): number {
  for (let size = max; size > min; size -= 0.5) {
    ctx.font = font(size)
    spacing(ctx, size * track)
    if (ctx.measureText(text).width <= width) return size
  }
  ctx.font = font(min)
  spacing(ctx, min * track)
  return min
}

/** An image scaled to cover (or fit inside) a box, centred. */
function drawImageIn(ctx: Ctx, img: HTMLImageElement, x: number, y: number, w: number, h: number, mode: 'cover' | 'contain') {
  const k = (mode === 'cover' ? Math.max : Math.min)(w / img.naturalWidth, h / img.naturalHeight)
  const dw = img.naturalWidth * k
  const dh = img.naturalHeight * k
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}

/** The basketball in the front's corner. */
function drawBall(ctx: Ctx, cx: number, cy: number, r: number) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = '#ee6b35'
  ctx.fill()
  ctx.clip()
  ctx.strokeStyle = '#161616'
  ctx.lineWidth = r * 0.07
  ctx.lineCap = 'round'
  ctx.translate(cx, cy)
  ctx.rotate(-0.5)
  ctx.beginPath()
  ctx.moveTo(-r, 0)
  ctx.lineTo(r, 0)
  ctx.moveTo(0, -r)
  ctx.lineTo(0, r)
  ctx.stroke()
  for (const s of [-1, 1]) {
    ctx.beginPath()
    ctx.arc(s * r * 1.32, 0, r * 0.92, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

/** An empty photo slot: a person outline and what to do. */
function drawEmptyPhoto(ctx: Ctx, x: number, y: number, w: number, h: number, label: string) {
  ctx.save()
  ctx.fillStyle = 'rgb(255 255 255 / .14)'
  const cx = x + w / 2
  const cy = y + h * 0.42
  const r = Math.min(w, h) * 0.13
  ctx.beginPath()
  ctx.arc(cx, cy - r * 0.9, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(cx, cy + r * 1.9, r * 1.8, r * 1.4, 0, Math.PI, 0)
  ctx.fill()
  if (label) {
    ctx.fillStyle = 'rgb(255 255 255 / .45)'
    ctx.font = `700 ${Math.max(9, r * 0.42)}px ${SANS}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(label, cx, cy + r * 3)
  }
  ctx.restore()
}

export function drawFront(ctx: Ctx, card: CardData, a: CardAssets) {
  const [main, frame, ink] = card.colors
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, CARD_W, CARD_H)

  // the frame, the dark panel inside it
  roundRect(ctx, 23, 8, 454, 662, 13)
  ctx.fillStyle = frame
  ctx.fill()
  const { x, y, w, h } = PHOTO_SLOT
  ctx.save()
  roundRect(ctx, x, y, w, h, 7)
  ctx.fillStyle = '#161616'
  ctx.fill()
  ctx.clip()
  if (a.photo && a.samplePhoto) {
    // the sample cut-out: the player standing in the middle of the panel, as on the mock
    ctx.drawImage(a.photo, 52, 24, 404, 539)
  } else if (a.photo) {
    drawImageIn(ctx, a.photo, x, y, w, h, 'cover')
  } else {
    drawEmptyPhoto(ctx, x, y, w, h - 110, '上傳你的打球照')
  }
  ctx.restore()

  drawBall(ctx, 423, 66, 37)

  // name plate
  ctx.save()
  roundRect(ctx, 36, 549, 428, 111, 3)
  ctx.fillStyle = main
  ctx.fill()
  ctx.restore()
  let textL = 36
  if (a.logo) {
    roundRect(ctx, 43, 556, 94, 94, 7)
    ctx.fillStyle = '#fff'
    ctx.fill()
    drawImageIn(ctx, a.logo, 51, 564, 78, 78, 'contain')
    textL = 137
  }

  const name = displayName(card.name)
  if (name) {
    const words = name.split(' ')
    const lines = words.length > 2 ? [words[0], words.slice(1).join(' ')] : words
    const width = 464 - textL - 30
    const font = (s: number) => `400 ${s}px ${DISPLAY}`
    const size = Math.min(...lines.map((l) => fitSize(ctx, l, font, 27, 12, width, 0.1)))
    ctx.font = font(size)
    spacing(ctx, size * 0.1)
    ctx.fillStyle = ink
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const cx = (textL + 464) / 2 + (size * 0.1) / 2 // letter-spacing adds a gap after the last letter too
    const gap = size * 1.42
    const top = 604.5 - ((lines.length - 1) * gap) / 2
    lines.forEach((l, i) => ctx.fillText(l, cx, top + i * gap))
    spacing(ctx, 0)
  }
}

/* the back's 個人簡介: wrapped by character (Chinese has no spaces), Latin words kept whole */

const CLOSING = /^[，。、；：！？」』）》〉】,.;:!?)\]}%…—]/u
const tokenize = (s: string) => s.match(/[A-Za-z0-9'’\-.%]+|\s+|./gu) ?? []

function wrapParagraph(ctx: Ctx, text: string, width: number): string[][] {
  const lines: string[][] = []
  let line: string[] = []
  let w = 0
  for (const t of tokenize(text)) {
    if (!line.length && /^\s+$/.test(t)) continue
    const tw = ctx.measureText(t).width
    if (line.length && w + tw > width) {
      // closing punctuation never starts a line: the character before it moves down with it
      const carry = CLOSING.test(t) && line.length > 1 ? [line.pop()!] : []
      while (line.length && /^\s+$/.test(line[line.length - 1])) line.pop()
      lines.push(line)
      line = carry
      w = carry.reduce((n, c) => n + ctx.measureText(c).width, 0)
      if (/^\s+$/.test(t)) continue
    }
    line.push(t)
    w += tw
  }
  if (line.length) lines.push(line)
  return lines
}

function drawBio(ctx: Ctx, bio: string, x: number, top: number, width: number, bottom: number) {
  const paras = bio.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)
  if (!paras.length) {
    ctx.fillStyle = 'rgb(0 0 0 / .35)'
    ctx.font = `500 13px ${SANS}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('按「編輯卡片」寫下你的球員簡介', CARD_W / 2, (top + bottom) / 2)
    return
  }
  let size = 13.6
  let laid: string[][][] = []
  for (; size >= 10; size -= 0.4) {
    ctx.font = `500 ${size}px ${SANS}`
    laid = paras.map((p) => wrapParagraph(ctx, p, width))
    const lh = size * 1.8
    const height = laid.reduce((n, l) => n + l.length * lh, 0) + (laid.length - 1) * lh * 0.75
    if (height <= bottom - top) break
  }
  size = Math.max(size, 10)
  ctx.font = `500 ${size}px ${SANS}`
  const lh = size * 1.8
  ctx.fillStyle = '#161616'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  let y = top + size
  outer: for (const lines of laid) {
    for (let i = 0; i < lines.length; i++) {
      if (y + lh > bottom + size) {
        // out of room even at the smallest size: end the text with an ellipsis
        ctx.fillText('…', x, y - lh)
        break outer
      }
      const toks = lines[i]
      const widths = toks.map((t) => ctx.measureText(t).width)
      const used = widths.reduce((n, v) => n + v, 0)
      // justify every line but a paragraph's last, as on the mock
      const extra = i < lines.length - 1 && toks.length > 1 ? (width - used) / (toks.length - 1) : 0
      let cx = x
      toks.forEach((t, j) => {
        ctx.fillText(t, cx, y)
        cx += widths[j] + (extra > 0 && extra < size * 1.5 ? extra : 0)
      })
      y += lh
    }
    y += lh * 0.75
  }
}

/** column x positions; SEASON and TEAM sit left, the numbers centred */
const STAT_X = [28, 92, 168, 203, 241, 279, 316, 353, 389, 424, 459]

export function drawBack(ctx: Ctx, card: CardData, a: CardAssets) {
  const [main, frame, ink] = card.colors
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, CARD_W, CARD_H)

  // header: frame, a 主色 panel (so 第三色 sits on 主色 here as on the front), portrait, name, logo, team, number
  roundRect(ctx, 23, 19, 454, 171, 13)
  ctx.fillStyle = frame
  ctx.fill()
  roundRect(ctx, 30, 26, 440, 157, 6)
  ctx.fillStyle = main
  ctx.fill()

  const P = PORTRAIT_SLOT
  ctx.save()
  ctx.beginPath()
  ctx.rect(P.x, P.y, P.w, P.h)
  ctx.clip()
  ctx.fillStyle = a.portrait ? '#fff' : '#262626'
  ctx.fillRect(P.x, P.y, P.w, P.h)
  if (a.portrait) drawImageIn(ctx, a.portrait, P.x, P.y, P.w, P.h, 'cover')
  else drawEmptyPhoto(ctx, P.x, P.y + 14, P.w, P.h, '')
  ctx.restore()

  // the jersey number: a big outline on the right, behind the text
  const num = card.number.trim()
  if (num) {
    const size = fitSize(ctx, num, (s) => `300 ${s}px ${NUM}`, 92, 40, 150)
    ctx.font = `300 ${size}px ${NUM}`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.save()
    ctx.globalAlpha = 0.72
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.3
    ctx.strokeText(num, 464, 177)
    ctx.restore()
  }

  const name = displayName(card.name)
  if (name) {
    fitSize(ctx, name, (s) => `400 ${s}px ${DISPLAY}`, 19, 10, 306, 0.08)
    ctx.fillStyle = ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(name, 154, 75)
    spacing(ctx, 0)
  }
  if (a.logo) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(154, 94, 120, 34)
    ctx.clip()
    // a logo's own proportions, left-aligned
    const k = Math.min(110 / a.logo.naturalWidth, 32 / a.logo.naturalHeight)
    ctx.drawImage(a.logo, 154, 95 + (32 - a.logo.naturalHeight * k) / 2, a.logo.naturalWidth * k, a.logo.naturalHeight * k)
    ctx.restore()
  }
  const team = card.team.trim().toUpperCase()
  if (team) {
    fitSize(ctx, team, (s) => `500 ${s}px ${SANS}`, 15, 9, 222)
    ctx.fillStyle = ink
    ctx.textAlign = 'left'
    ctx.fillText(team, 154, 160)
  }

  drawBio(ctx, card.bio, 27, 214, 446, 516)

  // a ridge across the card above the stats
  ctx.fillStyle = '#d6d6d6'
  ctx.fillRect(0, 530, CARD_W, 2.4)
  const shade = ctx.createLinearGradient(0, 532.4, 0, 540)
  shade.addColorStop(0, 'rgb(0 0 0 / .16)')
  shade.addColorStop(1, 'rgb(0 0 0 / 0)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 532.4, CARD_W, 7.6)

  // stats: labels, then the season's row on a black band
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#161616'
  ctx.font = `600 9.6px ${NUM}`
  STAT_COLUMNS.forEach((c, i) => {
    ctx.textAlign = i < 2 ? 'left' : 'center'
    ctx.fillText(c.label, STAT_X[i], 557)
  })
  ctx.fillRect(22, 563, 456, 19.5)
  ctx.fillStyle = '#fff'
  STAT_COLUMNS.forEach((c, i) => {
    const v = card.stats[c.key].trim().toUpperCase() || '–'
    ctx.textAlign = i < 2 ? 'left' : 'center'
    const max = i === 1 ? 70 : i === 0 ? 60 : 34
    fitSize(ctx, v, (s) => `500 ${s}px ${NUM}`, 10, 6.5, max)
    ctx.fillText(v, STAT_X[i], 576.5)
  })

  // HOOPERALLY. | joji, and the copyright
  if (a.wordmark) ctx.drawImage(a.wordmark, 113, 616.5, 140, 140 * (25 / 332))
  ctx.fillStyle = '#161616'
  ctx.fillRect(266.5, 604, 2, 34)
  if (a.credit) ctx.drawImage(a.credit, 281, 605, 32.8 * DBJ_ASPECT, 32.8)
  ctx.font = `500 12.8px ${SANS}`
  ctx.textAlign = 'center'
  ctx.fillText(COPYRIGHT, CARD_W / 2, 671)
}

/* ---------- 簽名卡: a prism-foil autograph card ---------- */

type RGB = [number, number, number]
const rgb = (hex: string): RGB => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
/** `a` moved toward `b` by t (0 → a, 1 → b) */
const mix = (a: string, b: string, t: number, alpha = 1) => {
  const [x, y] = [rgb(a), rgb(b)]
  const c = x.map((v, i) => Math.round(v + (y[i] - v) * t))
  return `rgb(${c[0]} ${c[1]} ${c[2]} / ${alpha})`
}

/** a fixed random sequence, so the foil pattern is the same every time it's drawn */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Shattered prism foil over the area: shards of the team colours, white glints and dark gaps. */
function drawFoil(ctx: Ctx, main: string, frame: string, x0: number, y0: number, w: number, h: number, count: number, seed: number, strength = 1) {
  const r = seeded(seed)
  const g = ctx.createLinearGradient(x0, y0, x0 + w, y0 + h)
  g.addColorStop(0, mix(main, '#000', 0.55))
  g.addColorStop(0.5, mix(main, '#000', 0.25))
  g.addColorStop(1, mix(main, '#000', 0.6))
  ctx.fillStyle = g
  ctx.fillRect(x0, y0, w, h)
  const palette = [
    () => mix(main, '#fff', 0.08 + r() * 0.22, 0.9 * strength),
    () => mix(main, '#000', 0.3 + r() * 0.4, 0.9 * strength),
    () => mix(main, '#fff', 0.4, 0.8 * strength),
    () => mix(frame, '#fff', r() * 0.4, 0.8 * strength),
    () => `rgb(255 255 255 / ${(0.55 + r() * 0.4) * strength})`,
    () => mix(main, frame, 0.5, 0.7 * strength),
    () => `rgb(0 0 0 / ${0.45 * strength})`,
  ]
  const weights = [6, 5, 1, 3, 1.5, 2, 3]
  const total = weights.reduce((n, v) => n + v, 0)
  for (let i = 0; i < count; i++) {
    const cx = x0 + r() * w
    const cy = y0 + r() * h
    const size = 5 + r() ** 2 * 34
    const sides = 3 + Math.floor(r() * 3)
    const turn = r() * Math.PI * 2
    let pickN = r() * total
    let k = 0
    while (pickN > weights[k]) pickN -= weights[k++]
    ctx.fillStyle = palette[k]()
    ctx.beginPath()
    for (let j = 0; j < sides; j++) {
      const ang = turn + (j / sides) * Math.PI * 2 + (r() - 0.5) * 0.9
      const rad = size * (0.45 + r() * 0.75)
      const px = cx + Math.cos(ang) * rad
      const py = cy + Math.sin(ang) * rad * (0.6 + r() * 0.6)
      if (j) ctx.lineTo(px, py)
      else ctx.moveTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
  }
}

/** A window with a round top, like the tunnel a team runs out of. */
function arch(ctx: Ctx, x: number, y: number, w: number, h: number) {
  const r = w / 2
  ctx.beginPath()
  ctx.moveTo(x, y + h)
  ctx.lineTo(x, y + r)
  ctx.arc(x + r, y + r, r, Math.PI, 0)
  ctx.lineTo(x + w, y + h)
  ctx.closePath()
}

/** A ticket: rounded corners and a half-circle notch top and bottom where the stub tears off (as on the 球局 ticket). */
function ticket(ctx: Ctx, x: number, y: number, w: number, h: number, tear: number, r = 10, notch = 9) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(tear - notch, y)
  ctx.arc(tear, y, notch, Math.PI, 0, true)
  ctx.lineTo(x + w - r, y)
  ctx.arcTo(x + w, y, x + w, y + r, r)
  ctx.lineTo(x + w, y + h - r)
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
  ctx.lineTo(tear + notch, y + h)
  ctx.arc(tear, y + h, notch, 0, Math.PI, true)
  ctx.lineTo(x + r, y + h)
  ctx.arcTo(x, y + h, x, y + h - r, r)
  ctx.lineTo(x, y + r)
  ctx.arcTo(x, y, x + r, y, r)
  ctx.closePath()
}

/** The signature, its black strokes tinted `color`, fitted (centred) into the box. */
function drawSignature(ctx: Ctx, img: HTMLImageElement, color: string, x: number, y: number, w: number, h: number) {
  const k = Math.min(w / img.naturalWidth, h / img.naturalHeight)
  const s = document.createElement('canvas')
  s.width = Math.max(1, Math.round(img.naturalWidth * k * 3))
  s.height = Math.max(1, Math.round(img.naturalHeight * k * 3))
  const sx = s.getContext('2d')!
  sx.drawImage(img, 0, 0, s.width, s.height)
  sx.globalCompositeOperation = 'source-in'
  sx.fillStyle = color
  sx.fillRect(0, 0, s.width, s.height)
  const dw = s.width / 3
  const dh = s.height / 3
  ctx.drawImage(s, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}

// 簽名卡 layout (card units)
const ARCH = { x: 28, y: 28, w: 372, h: 492 }
const BAND = { x: 412, y: 28, w: 60, h: 492 }
const TICKET = { x: 24, y: 540, w: 452, h: 136, tear: 150 }

/**
 * 簽名卡: the team-colour shattered foil, the player in an arch (the tunnel to the court) over faint court
 * lines, the name running up a 主色 band beside it, and the autograph on a 球局-style ticket whose stub
 * carries the logo, team and number.
 */
export function drawAutoFront(ctx: Ctx, card: CardData, a: CardAssets) {
  const [main, frame, ink] = card.colors
  const A = ARCH
  const light = rgb(main).reduce((n, v) => n + v, 0) > 560

  drawFoil(ctx, main, frame, 0, 0, CARD_W, CARD_H, 520, 23)

  // inside the arch: deeper foil, a court seen from the baseline, a light behind the player
  ctx.save()
  arch(ctx, A.x, A.y, A.w, A.h)
  ctx.clip()
  drawFoil(ctx, main, frame, A.x, A.y, A.w, A.h, 240, 71, 0.5)
  const glow = ctx.createRadialGradient(A.x + A.w / 2, 250, 10, A.x + A.w / 2, 250, 300)
  glow.addColorStop(0, mix(main, '#fff', 0.3, 0.6))
  glow.addColorStop(1, 'rgb(0 0 0 / 0)')
  ctx.fillStyle = glow
  ctx.fillRect(A.x, A.y, A.w, A.h)
  ctx.strokeStyle = 'rgb(255 255 255 / .22)'
  ctx.lineWidth = 2
  const cx = A.x + A.w / 2
  // three-point line, the lane and the free-throw circle, from below
  ctx.beginPath()
  ctx.ellipse(cx, A.y + A.h, 165, 150, 0, Math.PI, Math.PI * 2)
  ctx.stroke()
  ctx.strokeRect(cx - 55, A.y + A.h - 170, 110, 170)
  ctx.beginPath()
  ctx.arc(cx, A.y + A.h - 170, 55, Math.PI, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([7, 7])
  ctx.beginPath()
  ctx.arc(cx, A.y + A.h - 170, 55, 0, Math.PI)
  ctx.stroke()
  ctx.setLineDash([])
  if (a.photo && a.samplePhoto) ctx.drawImage(a.photo, -9, 6, 435, 580)
  else if (a.photo) {
    // the upper part of a tall photo: the face, not the shoes
    const k = Math.max(A.w / a.photo.naturalWidth, A.h / a.photo.naturalHeight)
    const dw = a.photo.naturalWidth * k
    const dh = a.photo.naturalHeight * k
    ctx.drawImage(a.photo, A.x + (A.w - dw) / 2, A.y - (dh - A.h) * 0.3, dw, dh)
  } else drawEmptyPhoto(ctx, A.x, A.y + 40, A.w, A.h - 80, '上傳你的打球照')
  ctx.restore()

  // the arch's rim: 副色, with a fine light line inside
  arch(ctx, A.x, A.y, A.w, A.h)
  ctx.lineWidth = 6
  ctx.strokeStyle = frame
  ctx.stroke()
  arch(ctx, A.x + 6, A.y + 6, A.w - 12, A.h - 6)
  ctx.lineWidth = 1.2
  ctx.strokeStyle = 'rgb(255 255 255 / .6)'
  ctx.stroke()

  // the name, running up a 主色 band
  roundRect(ctx, BAND.x, BAND.y, BAND.w, BAND.h, BAND.w / 2)
  const band = ctx.createLinearGradient(BAND.x, 0, BAND.x + BAND.w, 0)
  band.addColorStop(0, mix(main, '#000', 0.25))
  band.addColorStop(0.5, main)
  band.addColorStop(1, mix(main, '#000', 0.25))
  ctx.fillStyle = band
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = frame
  ctx.stroke()
  const name = displayName(card.name)
  if (name) {
    ctx.save()
    ctx.translate(BAND.x + BAND.w / 2, BAND.y + BAND.h - 34)
    ctx.rotate(-Math.PI / 2)
    const size = fitSize(ctx, name, (s) => `400 ${s}px ${DISPLAY}`, 30, 12, BAND.h - 70, 0.08)
    ctx.fillStyle = ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(name, 0, size * 0.06)
    spacing(ctx, 0)
    ctx.restore()
  }
  // a small ball at the top of the band
  drawBall(ctx, BAND.x + BAND.w / 2, BAND.y + BAND.w / 2, BAND.w / 2 - 9)

  // the ticket: stub (logo, team, number) | the autograph on a signing line
  const T = TICKET
  ctx.save()
  ctx.shadowColor = 'rgb(0 0 0 / .4)'
  ctx.shadowBlur = 14
  ctx.shadowOffsetY = 5
  ticket(ctx, T.x, T.y, T.w, T.h, T.tear)
  ctx.fillStyle = '#f6f3ee'
  ctx.fill()
  ctx.restore()
  // the stub is 主色
  ctx.save()
  ticket(ctx, T.x, T.y, T.w, T.h, T.tear)
  ctx.clip()
  ctx.fillStyle = main
  ctx.fillRect(T.x, T.y, T.tear - T.x, T.h)
  ctx.restore()
  ctx.setLineDash([5, 5])
  ctx.strokeStyle = light ? 'rgb(0 0 0 / .3)' : 'rgb(0 0 0 / .25)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(T.tear, T.y + 12)
  ctx.lineTo(T.tear, T.y + T.h - 12)
  ctx.stroke()
  ctx.setLineDash([])

  const stubC = (T.x + T.tear) / 2
  if (a.logo) {
    roundRect(ctx, stubC - 25, T.y + 14, 50, 50, 8)
    ctx.fillStyle = '#fff'
    ctx.fill()
    drawImageIn(ctx, a.logo, stubC - 20, T.y + 19, 40, 40, 'contain')
  }
  ctx.fillStyle = ink
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  const num = card.number.trim()
  if (num) {
    ctx.font = `400 34px ${DISPLAY}`
    ctx.fillText(num, stubC, T.y + 104)
  }
  const team = card.team.trim().toUpperCase()
  if (team) {
    fitSize(ctx, team, (s) => `700 ${s}px ${SANS}`, 9.5, 6, T.tear - T.x - 18, 0.1)
    ctx.fillText(team, stubC, T.y + 124)
    spacing(ctx, 0)
  }

  // signing side
  const S = { x: T.tear + 16, y: T.y + 10, w: T.x + T.w - T.tear - 30, h: 82 }
  ctx.fillStyle = 'rgb(0 0 0 / .45)'
  ctx.font = `700 7.5px ${SANS}`
  ctx.textAlign = 'left'
  spacing(ctx, 1.6)
  ctx.fillText('AUTHENTIC AUTOGRAPH', S.x, T.y + 20)
  spacing(ctx, 0)
  if (a.wordmark) ctx.drawImage(a.wordmark, T.x + T.w - 16 - 92, T.y + 13, 92, 92 * (25 / 332))
  ctx.strokeStyle = 'rgb(0 0 0 / .35)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(S.x, T.y + 104)
  ctx.lineTo(S.x + S.w, T.y + 104)
  ctx.stroke()
  ctx.fillStyle = 'rgb(0 0 0 / .45)'
  ctx.font = `500 8px ${SANS}`
  ctx.fillText('SIGNED BY ' + (name || 'HOOPER'), S.x, T.y + 120)
  if (a.signature) {
    drawSignature(ctx, a.signature, mix(main, '#000', light ? 0.55 : 0.05), S.x, S.y + 14, S.w, S.h)
  } else {
    ctx.fillStyle = 'rgb(0 0 0 / .3)'
    ctx.font = `700 12px ${SANS}`
    ctx.textAlign = 'center'
    ctx.fillText('在「編輯卡片」簽名', S.x + S.w / 2, T.y + 70)
  }
}

/* ---------- 球衣碎片卡: a jersey swatch set into the card ---------- */

// 球衣碎片卡 layout (card units)
const PATCH_PHOTO = { x: 88, y: 20, w: 390, h: 574 }
const PATCH_BAND = { x: 22, y: 20, w: 56, h: 574 }
const PATCH_SLAB = { x: 278, y: 386, w: 190, h: 196 }
const PATCH_PLATE = { x: 22, y: 606, w: 456, h: 74 }

/**
 * Jersey mesh: the team colour with rows of tiny staggered holes, a trim stripe of 副色 / 第三色 down one
 * side (as on a jersey's side panel), loose fibres and a soft sheen, filling the box.
 */
function drawFabric(ctx: Ctx, main: string, trim: string, piping: string, x: number, y: number, w: number, h: number) {
  const r = seeded(30)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.fillStyle = main
  ctx.fillRect(x, y, w, h)
  // the trim: a slightly slanted stripe near the right edge, a fine line of 第三色 on each side
  ctx.save()
  ctx.translate(x + w * 0.8, y + h / 2)
  ctx.rotate(0.12)
  ctx.fillStyle = piping
  ctx.fillRect(-w * 0.1 - 3, -h, w * 0.2 + 6, h * 2)
  ctx.fillStyle = trim
  ctx.fillRect(-w * 0.1, -h, w * 0.2, h * 2)
  ctx.restore()
  // the mesh: each hole a dark dot with a lit lower rim
  const step = 4.2
  const dark = 'rgb(0 0 0 / .42)'
  const lit = 'rgb(255 255 255 / .16)'
  for (let row = 0, py = y + 1; py < y + h + step; row++, py += step * 0.88) {
    for (let px = x + (row % 2 ? step / 2 : 0); px < x + w + step; px += step) {
      ctx.fillStyle = lit
      ctx.beginPath()
      ctx.ellipse(px, py + 0.55, 1.15, 0.95, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = dark
      ctx.beginPath()
      ctx.ellipse(px, py, 1.05, 0.85, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  // fibres
  ctx.lineWidth = 0.5
  ctx.lineCap = 'round'
  for (let i = 0; i < 260; i++) {
    const fx = x + r() * w
    const fy = y + r() * h
    const ang = r() * Math.PI
    const len = 1.5 + r() * 4
    ctx.strokeStyle = r() < 0.5 ? `rgb(255 255 255 / ${0.06 + r() * 0.1})` : `rgb(0 0 0 / ${0.08 + r() * 0.12})`
    ctx.beginPath()
    ctx.moveTo(fx, fy)
    ctx.lineTo(fx + Math.cos(ang) * len, fy + Math.sin(ang) * len)
    ctx.stroke()
  }
  // a fold of light across it
  const sheen = ctx.createLinearGradient(x, y, x + w, y + h)
  sheen.addColorStop(0, 'rgb(255 255 255 / 0)')
  sheen.addColorStop(0.42, 'rgb(255 255 255 / .12)')
  sheen.addColorStop(0.55, 'rgb(255 255 255 / 0)')
  sheen.addColorStop(1, 'rgb(0 0 0 / .18)')
  ctx.fillStyle = sheen
  ctx.fillRect(x, y, w, h)
  ctx.restore()
}

/** The default swatch as a small picture, for the editor's tile. */
export function fabricPreview(colors: CardData['colors']): string {
  const c = document.createElement('canvas')
  const k = 2
  c.width = PATCH_SLOT.w * k
  c.height = PATCH_SLOT.h * k
  const ctx = c.getContext('2d')!
  ctx.scale(k, k)
  drawFabric(ctx, colors[0], colors[1], colors[2], 0, 0, PATCH_SLOT.w, PATCH_SLOT.h)
  return c.toDataURL('image/png')
}

/** Long light streaks on the team colour, like a photo taken at speed. */
function drawStreaks(ctx: Ctx, main: string, frame: string) {
  const r = seeded(9)
  const g = ctx.createLinearGradient(0, 0, CARD_W, CARD_H)
  g.addColorStop(0, mix(main, '#000', 0.2))
  g.addColorStop(0.5, mix(main, '#000', 0.45))
  g.addColorStop(1, mix(main, '#000', 0.15))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, CARD_W, CARD_H)
  ctx.save()
  ctx.translate(CARD_W / 2, CARD_H / 2)
  ctx.rotate(-0.38)
  for (let i = 0; i < 46; i++) {
    const y = (r() - 0.5) * 1000
    const x = (r() - 0.5) * 900
    const len = 160 + r() * 460
    const thick = 2 + r() ** 2 * 26
    const tone = r() < 0.35 ? mix(frame, '#fff', 0.2, 0.55) : mix(main, '#fff', 0.15 + r() * 0.4, 0.5)
    const s = ctx.createLinearGradient(x - len / 2, 0, x + len / 2, 0)
    s.addColorStop(0, 'rgb(0 0 0 / 0)')
    s.addColorStop(0.5, tone)
    s.addColorStop(1, 'rgb(0 0 0 / 0)')
    ctx.fillStyle = s
    ctx.beginPath()
    ctx.ellipse(x, y, len / 2, thick / 2, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** Gold-ish foil text: 副色 lit toward white in the middle, a dark edge so it reads on the photo. */
function foilText(ctx: Ctx, text: string, frame: string, x: number, y: number, size: number) {
  const top = ctx.textBaseline === 'middle' ? y - size * 0.4 : y - size * 0.75
  const g = ctx.createLinearGradient(0, top, 0, top + size * 0.8)
  g.addColorStop(0, mix(frame, '#fff', 0.15))
  g.addColorStop(0.5, mix(frame, '#fff', 0.6))
  g.addColorStop(1, mix(frame, '#000', 0.15))
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgb(0 0 0 / .55)'
  ctx.strokeText(text, x, y)
  ctx.fillStyle = g
  ctx.fillText(text, x, y)
  ctx.restore()
}

/**
 * 球衣碎片卡: the action photo in a 副色 frame over team-colour speed streaks, the team's name running up
 * the left in outlined letters, a swatch of the player's jersey set into a dark window, and the name on a plate with the logo in a round badge.
 */
export function drawPatchFront(ctx: Ctx, card: CardData, a: CardAssets) {
  const [main, frame, ink] = card.colors
  drawStreaks(ctx, main, frame)

  // the photo, in a 副色 frame with a fine light line inside
  const P = PATCH_PHOTO
  ctx.save()
  ctx.shadowColor = 'rgb(0 0 0 / .45)'
  ctx.shadowBlur = 16
  ctx.shadowOffsetY = 6
  roundRect(ctx, P.x - 5, P.y - 5, P.w + 10, P.h + 10, 12)
  ctx.fillStyle = frame
  ctx.fill()
  ctx.restore()
  ctx.save()
  roundRect(ctx, P.x, P.y, P.w, P.h, 8)
  ctx.fillStyle = '#161616'
  ctx.fill()
  ctx.clip()
  const glow = ctx.createRadialGradient(P.x + P.w / 2, P.y + P.h * 0.35, 10, P.x + P.w / 2, P.y + P.h * 0.35, P.h * 0.7)
  glow.addColorStop(0, mix(main, '#fff', 0.25, 0.7))
  glow.addColorStop(1, 'rgb(0 0 0 / 0)')
  ctx.fillStyle = glow
  ctx.fillRect(P.x, P.y, P.w, P.h)
  if (a.photo && a.samplePhoto) ctx.drawImage(a.photo, 52, 26, 450, 600)
  else if (a.photo) drawImageIn(ctx, a.photo, P.x, P.y, P.w, P.h, 'cover')
  else drawEmptyPhoto(ctx, P.x, P.y, P.w, P.h - 200, '上傳你的打球照')
  ctx.restore()
  roundRect(ctx, P.x + 4, P.y + 4, P.w - 8, P.h - 8, 6)
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgb(255 255 255 / .45)'
  ctx.stroke()

  // the team, running up a 主色 band in outlined letters
  const B = PATCH_BAND
  roundRect(ctx, B.x, B.y, B.w, B.h, 10)
  const band = ctx.createLinearGradient(B.x, 0, B.x + B.w, 0)
  band.addColorStop(0, mix(main, '#000', 0.3))
  band.addColorStop(0.5, main)
  band.addColorStop(1, mix(main, '#000', 0.3))
  ctx.fillStyle = band
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = frame
  ctx.stroke()
  const team = card.team.trim().toUpperCase()
  if (team) {
    ctx.save()
    ctx.translate(B.x + B.w / 2, B.y + B.h - 92)
    ctx.rotate(-Math.PI / 2)
    const size = fitSize(ctx, team, (s) => `400 ${s}px ${DISPLAY}`, 40, 12, B.h - 120, 0.04)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.fillStyle = mix(frame, main, 0.65, 0.5)
    ctx.fillText(team, 0, size * 0.05)
    ctx.lineWidth = 1.6
    ctx.strokeStyle = frame
    ctx.strokeText(team, 0, size * 0.05)
    spacing(ctx, 0)
    ctx.restore()
  }

  // the swatch: a dark slab, a 副色 window with a bevel, the fabric sunk inside it
  const S = PATCH_SLAB
  const W = PATCH_SLOT
  ctx.save()
  roundRect(ctx, S.x, S.y, S.w, S.h, 8)
  const slab = ctx.createLinearGradient(0, S.y, 0, S.y + S.h)
  slab.addColorStop(0, 'rgb(10 10 14 / .55)')
  slab.addColorStop(1, 'rgb(10 10 14 / .82)')
  ctx.fillStyle = slab
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = mix(frame, '#fff', 0.3, 0.7)
  ctx.stroke()
  ctx.restore()
  roundRect(ctx, W.x - 4, W.y - 4, W.w + 8, W.h + 8, 12)
  const bevel = ctx.createLinearGradient(W.x, W.y, W.x + W.w, W.y + W.h)
  bevel.addColorStop(0, mix(frame, '#fff', 0.5))
  bevel.addColorStop(0.5, frame)
  bevel.addColorStop(1, mix(frame, '#000', 0.4))
  ctx.fillStyle = bevel
  ctx.fill()
  ctx.save()
  roundRect(ctx, W.x, W.y, W.w, W.h, 9)
  ctx.clip()
  if (a.patch) drawImageIn(ctx, a.patch, W.x, W.y, W.w, W.h, 'cover')
  else drawFabric(ctx, main, frame, ink, W.x, W.y, W.w, W.h)
  // sunk in: shade along the top and left edges
  ctx.shadowColor = 'rgb(0 0 0 / .75)'
  ctx.shadowBlur = 10
  ctx.shadowOffsetX = 3
  ctx.shadowOffsetY = 3
  ctx.lineWidth = 8
  ctx.strokeStyle = 'rgb(0 0 0 / .5)'
  roundRect(ctx, W.x - 4, W.y - 4, W.w + 8, W.h + 8, 12)
  ctx.stroke()
  ctx.restore()

  // GAME-WORN JERSEY, up the slab's right side
  ctx.save()
  ctx.translate(S.x + S.w - 13, W.y + W.h)
  ctx.rotate(-Math.PI / 2)
  ctx.fillStyle = 'rgb(255 255 255 / .85)'
  ctx.font = `700 8.5px ${SANS}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  spacing(ctx, 1.4)
  ctx.fillText('GAME-WORN JERSEY', 0, 0)
  spacing(ctx, 0)
  ctx.restore()

  // the name plate: 主色 with a 副色 rule along the top, the logo in a round badge, the number on the right
  const L = PATCH_PLATE
  ctx.save()
  ctx.shadowColor = 'rgb(0 0 0 / .4)'
  ctx.shadowBlur = 10
  ctx.shadowOffsetY = 3
  roundRect(ctx, L.x, L.y, L.w, L.h, 8)
  const plate = ctx.createLinearGradient(0, L.y, 0, L.y + L.h)
  plate.addColorStop(0, mix(main, '#fff', 0.12))
  plate.addColorStop(1, mix(main, '#000', 0.2))
  ctx.fillStyle = plate
  ctx.fill()
  ctx.restore()
  ctx.save()
  roundRect(ctx, L.x, L.y, L.w, L.h, 8)
  ctx.clip()
  ctx.fillStyle = frame
  ctx.fillRect(L.x, L.y, L.w, 4)
  ctx.restore()

  const badge = { cx: L.x + 44, cy: L.y + L.h / 2 - 8, r: 42 }
  let textL = L.x + 22
  if (a.logo) {
    ctx.beginPath()
    ctx.arc(badge.cx, badge.cy, badge.r, 0, Math.PI * 2)
    ctx.fillStyle = frame
    ctx.fill()
    ctx.beginPath()
    ctx.arc(badge.cx, badge.cy, badge.r - 4, 0, Math.PI * 2)
    ctx.fillStyle = '#fff'
    ctx.fill()
    ctx.save()
    ctx.clip()
    const k = (badge.r - 10) * Math.SQRT2
    drawImageIn(ctx, a.logo, badge.cx - k / 2, badge.cy - k / 2, k, k, 'contain')
    ctx.restore()
    textL = badge.cx + badge.r + 16
  }

  const num = card.number.trim()
  let textR = L.x + L.w - 20
  if (num) {
    ctx.font = `400 30px ${DISPLAY}`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    foilText(ctx, '#' + num, frame, textR, L.y + L.h / 2 + 3, 30)
    textR -= ctx.measureText('#' + num).width + 16
  }
  const name = displayName(card.name)
  if (name) {
    const size = fitSize(ctx, name, (s) => `400 ${s}px ${DISPLAY}`, 30, 11, textR - textL, 0.06)
    ctx.fillStyle = ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(name, textL, L.y + L.h / 2 + 2 + size * 0.04)
    spacing(ctx, 0)
  }
}

/** One side drawn at `scale` × the card's units. */
export function renderSide(canvas: HTMLCanvasElement, side: 'front' | 'back', card: CardData, a: CardAssets, scale: number) {
  const w = Math.round(CARD_W * scale)
  const h = Math.round(CARD_H * scale)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.imageSmoothingQuality = 'high'
  if (side === 'back') drawBack(ctx, card, a)
  else if (card.template === 'auto') drawAutoFront(ctx, card, a)
  else if (card.template === 'patch') drawPatchFront(ctx, card, a)
  else drawFront(ctx, card, a)
}

const fileBase = (card: CardData) =>
  'hooper-card-' + (displayName(card.name).replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'me')

/** A canvas as a PNG file, without waiting (toBlob is async). */
function pngFile(c: HTMLCanvasElement, name: string): File {
  const url = c.toDataURL('image/png')
  const bin = atob(url.slice(url.indexOf(',') + 1))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new File([bytes], name, { type: 'image/png' })
}

/** One side as a PNG file, 1500 × 2100. */
export function cardFile(card: CardData, a: CardAssets, side: 'front' | 'back'): File {
  const c = document.createElement('canvas')
  renderSide(c, side, card, a, 3)
  return pngFile(c, `${fileBase(card)}-${side}.png`)
}

/** Both sides as PNG files, made without waiting so the share menu can open straight from the tap. */
export function cardFiles(card: CardData, a: CardAssets): File[] {
  return (['front', 'back'] as const).map((side) => cardFile(card, a, side))
}

/* ---------- 限時動態: the card on white with faint courts, 1080 × 1920 ---------- */

const STORY_W = 1080
const STORY_H = 1920
// the card, from the Figma story frame
const STORY_CARD = { x: 59, y: 209, w: 964 }
/** the faint courts: rows staggered like bricks, some hidden behind the card */
const STORY_COURT_W = 196
const STORY_COURT_STEP_X = 520
const STORY_COURT_STEP_Y = 96
/** 宣傳: the site's address and its QR code under the card (the real domain, wherever the page runs) */
const SITE_URL = 'https://hooperally.com'
const SITE_LABEL = 'hooperally.com'
const STORY_QR = 84

/** The black court drawing as a light grey shape (its darkness becomes the alpha). */
function fadeCourt(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  const x = c.getContext('2d')!
  x.drawImage(img, 0, 0)
  const data = x.getImageData(0, 0, c.width, c.height)
  const p = data.data
  for (let i = 0; i < p.length; i += 4) {
    const dark = 255 - (p[i] + p[i + 1] + p[i + 2]) / 3
    p[i + 3] = dark * 0.11
    p[i] = p[i + 1] = p[i + 2] = 0
  }
  x.putImageData(data, 0, 0)
  return c
}

/** The side shown, as an Instagram story: on white with faint courts, YOU. UP NEXT. and HOOPERALLY. | joji below. */
export async function renderCardStory(card: CardData, a: CardAssets, side: 'front' | 'back'): Promise<File> {
  await loadCardFonts(card).catch(() => undefined)
  const k = STORY_CARD.w / CARD_W
  const card3 = document.createElement('canvas')
  renderSide(card3, side, card, a, k)
  return cardStory(card3, card3.width, card3.height, `${fileBase(card)}-story.png`)
}

/**
 * The same story for a 球員卡收藏 card: drawn from its saved picture (`url`, in Blob storage), since the
 * photos it was made from stay on the phone that made it.
 */
export async function renderKeptCardStory(url: string, name: string): Promise<File> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    // the picture must allow cross-origin use, or the canvas could not be saved
    i.crossOrigin = 'anonymous'
    i.onload = () => resolve(i)
    i.onerror = reject
    i.src = url
  })
  const w = STORY_CARD.w
  return cardStory(img, w, w * (img.naturalHeight / img.naturalWidth), `${name}-story.png`)
}

/** The story around a card picture drawn `w` × `h` at the card's place. */
async function cardStory(card3: CanvasImageSource, cw: number, ch: number, name: string): Promise<File> {
  await Promise.all([
    document.fonts?.load(`400 32px ${DISPLAY}`, 'YOU.UPNEXT'),
    document.fonts?.load(`700 26px ${SANS}`, SITE_LABEL),
  ]).catch(() => undefined)
  const [court, qr, wordmark, credit] = await Promise.all([
    cached(courtBlack),
    QRCode.toDataURL(SITE_URL, { margin: 0, width: STORY_QR * 4, errorCorrectionLevel: 'M', color: { dark: '#161616ff', light: '#ffffffff' } }).then(cached, () => null),
    cached(svgUrl(wordmarkSvg, '#161616')),
    cached(svgUrl(dbjSvg, '#161616')),
  ])

  const c = document.createElement('canvas')
  c.width = STORY_W
  c.height = STORY_H
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, STORY_W, STORY_H)

  if (court) {
    const faint = fadeCourt(court)
    const h = STORY_COURT_W * (court.naturalHeight / court.naturalWidth)
    for (let row = 0, y = -40; y < STORY_H; row++, y += STORY_COURT_STEP_Y) {
      for (let x = (row % 2 ? 30 : 290) - STORY_COURT_STEP_X; x < STORY_W; x += STORY_COURT_STEP_X) {
        ctx.drawImage(faint, x, y, STORY_COURT_W, h)
      }
    }
  }

  // the card, with its shadow
  const { x, y } = STORY_CARD
  // on its own layer: the card is the sticker of the Instagram story (storyLayers.ts)
  const cardLayer = layerLike(c)
  const cardCtx = cardLayer.getContext('2d')!
  cardCtx.shadowColor = 'rgb(0 0 0 / .4)'
  cardCtx.shadowBlur = 30
  cardCtx.shadowOffsetY = 14
  cardCtx.drawImage(card3, x, y, cw, ch)

  // under it: YOU. UP NEXT.    HOOPERALLY. | joji
  //           hooperally.com                    [QR]
  ctx.fillStyle = '#161616'
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.font = `400 32px ${DISPLAY}`
  spacing(ctx, 5)
  ctx.fillText('YOU. UP NEXT.', 66, 1687)
  spacing(ctx, 0)
  if (wordmark) ctx.drawImage(wordmark, 632, 1668, 198, 198 * (25 / 332))
  ctx.fillRect(850, 1650, 5, 50)
  if (credit) ctx.drawImage(credit, 873, 1652, DBJ_STORY_H * DBJ_ASPECT, DBJ_STORY_H)
  ctx.font = `700 26px ${SANS}`
  ctx.fillText(SITE_LABEL, 68, 1788)
  if (qr) {
    // a white pad keeps the code scannable over the faint courts
    ctx.fillStyle = '#fff'
    ctx.fillRect(1023 - STORY_QR - 8, 1726 - 8, STORY_QR + 16, STORY_QR + 16)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(qr, 1023 - STORY_QR, 1726, STORY_QR, STORY_QR)
  }

  // the sticker: the card with room for its shadow (blur 30, 14 down)
  return finishStory(c, cardLayer, { x: x - 34, y: y - 22, w: cw + 68, h: ch + 72 }, name)
}
