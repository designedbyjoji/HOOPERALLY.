import type { EventCardData } from '../types'
import battleLaImg from '../assets/Battle LA.png'

/**
 * Home's「打個比賽？」: tournaments promoted on Home, one card per page of the carousel.
 * These built-in ones come first, then the 賽事刊登 an admin approved (db.events), then the card
 * that invites organizers to 刊登賽事 (/events/new).
 */
export const BUILTIN_EVENTS: (EventCardData & { id: string })[] = [
  {
    id: 'battle-la',
    title: '2026 臺大文學院籃球邀請賽',
    subtitle: 'Battle LA.',
    tagline1: 'ONE CUP,',
    tagline2: 'ONE CHAMP.',
    image: battleLaImg,
    url: 'https://ntuclacup.ntulissa.com',
  },
]

/** Field lengths, kept in step with api/action.ts submitEvent. */
export const EVENT_LIMITS = { title: 30, subtitle: 30, tagline: 24, organizer: 40, contact: 100, note: 500 } as const

/** Longest side of a stored 主視覺, and the server's limit on its data URL (api/action.ts MAX_EVENT_IMAGE). */
const MAX_SIDE = 1600
const MAX_DATA_URL = 1_900_000

/** Shrink a 主視覺 for upload: a JPEG, all of it kept (the card crops it as `cover`). */
export async function prepareEventImage(file: File): Promise<string> {
  const img = await createImageBitmap(file)
  try {
    const encode = (side: number, quality: number) => {
      const k = Math.min(1, side / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.width * k))
      c.height = Math.max(1, Math.round(img.height * k))
      const ctx = c.getContext('2d')!
      // a transparent PNG would turn black as a JPEG: lay it on the card's own dark grey
      ctx.fillStyle = '#161616'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.drawImage(img, 0, 0, c.width, c.height)
      return c.toDataURL('image/jpeg', quality)
    }
    let url = encode(MAX_SIDE, 0.86)
    for (const [side, q] of [[1400, 0.82], [1200, 0.8], [1000, 0.78]] as const) if (url.length > MAX_DATA_URL) url = encode(side, q)
    if (url.length > MAX_DATA_URL) throw new Error('image too large')
    return url
  } finally {
    img.close()
  }
}

/** "2027-03-14" → "2027/3/14" */
export const shortDate = (d: string) => d.replace(/^(\d{4})-0?(\d{1,2})-0?(\d{1,2})$/, '$1/$2/$3')
