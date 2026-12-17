import modelPhoto from '../assets/Model.png'
import modelAvatar from '../assets/model-portrait.png'
import wordmarkSvg from '../assets/HOOPERALLY..svg?raw'
import dbjSvg from '../assets/DBJ.svg?raw'
import courtBlack from '../assets/court-black.jpg'
import QRCode from 'qrcode'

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

/** the front's design: 經典 (the original card) or 簽名卡 (a prism-foil autograph card) */
export type CardTemplate = 'classic' | 'auto'

export const TEMPLATES: { id: CardTemplate; name: string }[] = [
  { id: 'classic', name: '經典' },
  { id: 'auto', name: '簽名卡' },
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
  /** has agreed that the photos are of themselves or used with consent */
  consent: boolean
}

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
  consent: false,
}

/** the slots a photo is cropped to: width / height */
export const PHOTO_SLOT = { x: 30, y: 15, w: 440, h: 648 }
export const PORTRAIT_SLOT = { x: 43, y: 39, w: 92, h: 130 }
export const PHOTO_ASPECT = PHOTO_SLOT.w / PHOTO_SLOT.h
export const PORTRAIT_ASPECT = PORTRAIT_SLOT.w / PORTRAIT_SLOT.h

/* ---------- storage (IndexedDB: photos are too big for localStorage) ---------- */

const DB = 'hooperally-card'
const STORE = 'card'
let opening: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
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
export async function readLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    const k = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * k))
    c.height = Math.max(1, Math.round(img.naturalHeight * k))
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/png')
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
  const [p, pt, l, sig, wordmark, credit] = await Promise.all([
    photo ? cached(photo) : null,
    portrait ? cached(portrait) : null,
    logo ? cached(logo) : null,
    signature ? cached(signature) : null,
    cached(svgUrl(wordmarkSvg, '#161616')),
    cached(svgUrl(dbjSvg, '#161616')),
  ])
  return {
    photo: p, portrait: pt, logo: l, signature: sig, wordmark, credit,
    samplePhoto: card.photo === null,
    photoCutout: !!p && seeThrough(p),
  }
}

/* ---------- fonts ---------- */

const SANS = `'Chiron Hei HK', 'PingFang TC', 'Noto Sans TC', sans-serif`
const DISPLAY = `'Dela Gothic One', ${SANS}`
const NUM = `'Helvetica Neue', Helvetica, Roboto, Arial, ${SANS}`
const COPYRIGHT = '© 2026 Designed by Joji Co., Ltd. All Rights Reserved.'

/** The fonts are split by unicode range: load exactly the characters this card draws. */
export function loadCardFonts(card: CardData): Promise<unknown> {
  if (!document.fonts?.load) return Promise.resolve()
  const name = displayName(card.name)
  const text = card.bio + card.team + card.stats.team + COPYRIGHT
  return Promise.all([
    document.fonts.load(`400 30px ${DISPLAY}`, name || 'A'),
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
  if (a.credit) ctx.drawImage(a.credit, 281, 605, 106, 106 * (66 / 213))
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

/** A polygon with each corner cut off by its own amount: [top-left, top-right, bottom-right, bottom-left]. */
function chamfer(ctx: Ctx, x: number, y: number, w: number, h: number, c: [number, number, number, number]) {
  const [tl, tr, br, bl] = c
  ctx.beginPath()
  ctx.moveTo(x + tl, y)
  ctx.lineTo(x + w - tr, y)
  ctx.lineTo(x + w, y + tr)
  ctx.lineTo(x + w, y + h - br)
  ctx.lineTo(x + w - br, y + h)
  ctx.lineTo(x + bl, y + h)
  ctx.lineTo(x, y + h - bl)
  ctx.lineTo(x, y + tl)
  ctx.closePath()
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

/** a brushed-silver fill across a box */
function silver(ctx: Ctx, y: number, h: number) {
  const g = ctx.createLinearGradient(0, y, 0, y + h)
  g.addColorStop(0, '#ffffff')
  g.addColorStop(0.45, '#e3e3e3')
  g.addColorStop(0.55, '#c9c9c9')
  g.addColorStop(1, '#f4f4f4')
  return g
}

const AUTO_WINDOW = { x: 27, y: 66, w: 446, h: 354 }

export function drawAutoFront(ctx: Ctx, card: CardData, a: CardAssets) {
  const [main, frame, ink] = card.colors
  const W = AUTO_WINDOW

  // the whole card is foil
  drawFoil(ctx, main, frame, 0, 0, CARD_W, CARD_H, 520, 23)

  // top band with the 副色 stripe, running into the window's frame
  ctx.fillStyle = mix(main, '#000', 0.15)
  chamfer(ctx, 14, 44, 472, 24, [10, 10, 0, 0])
  ctx.fill()
  ctx.fillStyle = frame
  ctx.fillRect(40, 58, 420, 4)

  // the photo window: deeper foil, a soft light behind the player
  ctx.save()
  chamfer(ctx, W.x, W.y, W.w, W.h, [26, 26, 8, 8])
  ctx.clip()
  drawFoil(ctx, main, frame, W.x, W.y, W.w, W.h, 260, 71, 0.55)
  const glow = ctx.createRadialGradient(250, 210, 20, 250, 210, 260)
  glow.addColorStop(0, mix(main, '#fff', 0.35, 0.7))
  glow.addColorStop(1, 'rgb(0 0 0 / 0)')
  ctx.fillStyle = glow
  ctx.fillRect(W.x, W.y, W.w, W.h)
  // light sweeps, like the lines across a foil card
  ctx.strokeStyle = 'rgb(255 255 255 / .14)'
  ctx.lineWidth = 1.2
  for (let i = 0; i < 7; i++) {
    ctx.beginPath()
    ctx.ellipse(250, 330, 120 + i * 34, 60 + i * 22, 0, Math.PI, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()

  // the player: a cut-out may rise out over the top band, a plain photo stays in the window
  ctx.save()
  if (a.photo && (a.samplePhoto || a.photoCutout)) {
    ctx.beginPath()
    ctx.rect(W.x, 20, W.w, W.y + W.h - 20)
    ctx.clip()
    if (a.samplePhoto) ctx.drawImage(a.photo, -20, -38, 540, 720)
    else drawImageIn(ctx, a.photo, W.x, W.y - 30, W.w, W.h + 30 + 80, 'cover')
  } else {
    chamfer(ctx, W.x, W.y, W.w, W.h, [26, 26, 8, 8])
    ctx.clip()
    if (a.photo) {
      // the upper part of a tall photo: the face, not the shoes
      const k = Math.max(W.w / a.photo.naturalWidth, W.h / a.photo.naturalHeight)
      const dh = a.photo.naturalHeight * k
      ctx.drawImage(a.photo, W.x + (W.w - a.photo.naturalWidth * k) / 2, W.y - (dh - W.h) * 0.3, a.photo.naturalWidth * k, dh)
    } else drawEmptyPhoto(ctx, W.x, W.y, W.w, W.h, '上傳你的打球照')
  }
  ctx.restore()

  // the window's silver rim
  chamfer(ctx, W.x, W.y, W.w, W.h, [26, 26, 8, 8])
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgb(0 0 0 / .55)'
  ctx.stroke()
  ctx.lineWidth = 1.6
  ctx.strokeStyle = 'rgb(255 255 255 / .85)'
  ctx.stroke()

  // HOOPERALLY. plate, top centre
  chamfer(ctx, 168, 30, 164, 30, [10, 10, 10, 10])
  ctx.fillStyle = silver(ctx, 30, 30)
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#2a2a2a'
  ctx.stroke()
  if (a.wordmark) ctx.drawImage(a.wordmark, 184, 40, 132, 132 * (25 / 332))

  // AUTO badge, top left
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(22, 18)
  ctx.lineTo(80, 18)
  ctx.lineTo(80, 64)
  ctx.lineTo(51, 82)
  ctx.lineTo(22, 64)
  ctx.closePath()
  ctx.fillStyle = '#161616'
  ctx.fill()
  ctx.lineWidth = 2.4
  ctx.strokeStyle = '#fff'
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `400 12.5px ${DISPLAY}`
  ctx.fillText('AUTO', 51, 46)
  ctx.font = `700 6.5px ${SANS}`
  spacing(ctx, 1.2)
  ctx.fillText('AUTHENTIC', 52, 60)
  spacing(ctx, 0)
  ctx.restore()

  // signature board: silver frame, a pale panel with faint repeated microtext, the autograph in 主色
  chamfer(ctx, 38, 424, 424, 148, [12, 12, 18, 18])
  ctx.fillStyle = silver(ctx, 424, 148)
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = 'rgb(0 0 0 / .45)'
  ctx.stroke()
  const P = { x: 74, y: 438, w: 352, h: 122 }
  ctx.save()
  ctx.beginPath()
  ctx.rect(P.x, P.y, P.w, P.h)
  ctx.fillStyle = '#ededed'
  ctx.fill()
  ctx.clip()
  ctx.translate(P.x + P.w / 2, P.y + P.h / 2)
  ctx.rotate(-0.6)
  ctx.fillStyle = 'rgb(0 0 0 / .07)'
  ctx.font = `700 6px ${SANS}`
  ctx.textAlign = 'left'
  spacing(ctx, 1)
  for (let row = -14; row <= 14; row++) {
    ctx.fillText('HOOPERALLY. AUTHENTIC SIGNATURE · '.repeat(6), -300 + (row % 2) * 40, row * 10)
  }
  spacing(ctx, 0)
  ctx.restore()
  if (a.signature) {
    // tint the black strokes 主色 (darkened a touch so a light colour still reads on the pale board)
    const s = document.createElement('canvas')
    const k = Math.min((P.w - 24) / a.signature.naturalWidth, (P.h - 14) / a.signature.naturalHeight)
    s.width = Math.max(1, Math.round(a.signature.naturalWidth * k * 3))
    s.height = Math.max(1, Math.round(a.signature.naturalHeight * k * 3))
    const sx = s.getContext('2d')!
    sx.drawImage(a.signature, 0, 0, s.width, s.height)
    sx.globalCompositeOperation = 'source-in'
    sx.fillStyle = mix(main, '#000', rgb(main).reduce((n, v) => n + v, 0) > 560 ? 0.55 : 0.05)
    sx.fillRect(0, 0, s.width, s.height)
    const dw = s.width / 3
    const dh = s.height / 3
    ctx.drawImage(s, P.x + (P.w - dw) / 2, P.y + (P.h - dh) / 2, dw, dh)
  } else {
    ctx.fillStyle = 'rgb(0 0 0 / .3)'
    ctx.font = `700 12px ${SANS}`
    ctx.textAlign = 'center'
    ctx.fillText('在「編輯卡片」簽名', CARD_W / 2, P.y + P.h / 2 + 4)
  }

  // name banner: 主色 bar, a 副色 stripe under it, the name in 第三色 with a dark outline
  chamfer(ctx, 30, 578, 440, 40, [14, 14, 14, 14])
  const bar = ctx.createLinearGradient(0, 578, 0, 618)
  bar.addColorStop(0, mix(main, '#fff', 0.25))
  bar.addColorStop(0.5, main)
  bar.addColorStop(1, mix(main, '#000', 0.3))
  ctx.fillStyle = bar
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = 'rgb(255 255 255 / .6)'
  ctx.stroke()
  ctx.fillStyle = frame
  chamfer(ctx, 62, 620, 376, 6, [0, 0, 6, 6])
  ctx.fill()

  const name = displayName(card.name)
  if (name) {
    const font = (s: number) => `900 ${s}px ${SANS}`
    const size = fitSize(ctx, name, font, 36, 14, 400 / 0.86, 0.02)
    ctx.save()
    ctx.translate(CARD_W / 2, 610)
    ctx.scale(0.86, 1) // condensed, like a card's name bar
    ctx.font = font(size)
    spacing(ctx, size * 0.02)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 5
    ctx.strokeStyle = 'rgb(0 0 0 / .75)'
    ctx.strokeText(name, 0, 0)
    const g = ctx.createLinearGradient(0, -size * 0.8, 0, 0)
    g.addColorStop(0, ink)
    g.addColorStop(0.55, mix(ink, '#8a8a8a', 0.35))
    g.addColorStop(1, ink)
    ctx.fillStyle = g
    ctx.fillText(name, 0, 0)
    spacing(ctx, 0)
    ctx.restore()
  }

  // team plate
  chamfer(ctx, 150, 634, 200, 28, [0, 0, 12, 12])
  ctx.fillStyle = silver(ctx, 634, 28)
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = 'rgb(0 0 0 / .45)'
  ctx.stroke()
  const team = card.team.trim().toUpperCase()
  if (team) {
    fitSize(ctx, team, (s) => `700 ${s}px ${SANS}`, 13, 7, 176, 0.12)
    ctx.fillStyle = '#161616'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(team, CARD_W / 2, 653)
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
  await Promise.all([
    loadCardFonts(card),
    document.fonts?.load(`400 32px ${DISPLAY}`, 'YOU.UPNEXT'),
    document.fonts?.load(`700 26px ${SANS}`, SITE_LABEL),
  ]).catch(() => undefined)
  const [court, qr] = await Promise.all([
    cached(courtBlack),
    QRCode.toDataURL(SITE_URL, { margin: 0, width: STORY_QR * 4, errorCorrectionLevel: 'M', color: { dark: '#161616ff', light: '#ffffffff' } }).then(cached, () => null),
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
  const { x, y, w } = STORY_CARD
  const k = w / CARD_W
  const card3 = document.createElement('canvas')
  renderSide(card3, side, card, a, k)
  ctx.save()
  ctx.shadowColor = 'rgb(0 0 0 / .4)'
  ctx.shadowBlur = 30
  ctx.shadowOffsetY = 14
  ctx.drawImage(card3, x, y)
  ctx.restore()

  // under it: YOU. UP NEXT.    HOOPERALLY. | joji
  //           hooperally.com                    [QR]
  ctx.fillStyle = '#161616'
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.font = `400 32px ${DISPLAY}`
  spacing(ctx, 5)
  ctx.fillText('YOU. UP NEXT.', 66, 1687)
  spacing(ctx, 0)
  if (a.wordmark) ctx.drawImage(a.wordmark, 632, 1668, 198, 198 * (25 / 332))
  ctx.fillRect(850, 1650, 5, 50)
  if (a.credit) ctx.drawImage(a.credit, 873, 1652, 150, 150 * (66 / 213))
  ctx.font = `700 26px ${SANS}`
  ctx.fillText(SITE_LABEL, 68, 1788)
  if (qr) {
    // a white pad keeps the code scannable over the faint courts
    ctx.fillStyle = '#fff'
    ctx.fillRect(1023 - STORY_QR - 8, 1726 - 8, STORY_QR + 16, STORY_QR + 16)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(qr, 1023 - STORY_QR, 1726, STORY_QR, STORY_QR)
  }

  return pngFile(c, `${fileBase(card)}-story.png`)
}
