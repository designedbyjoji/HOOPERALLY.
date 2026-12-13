import type { ShoeModel } from '../types'

/**
 * 實戰球鞋櫃 brands, shown as chips when adding a pair. Anything else goes in 「其他」 as free text.
 * Order: what players in Taiwan most often wear first.
 */
export const SHOE_BRANDS = ['Nike', 'Jordan', 'adidas', 'PUMA', 'Under Armour', 'New Balance', 'ANTA', 'Li-Ning', '361°', 'Converse'] as const

/**
 * Starter suggestions per brand, so the list isn't empty before players have added anything.
 * Models players add are suggested too (DB.shoeModels), so new releases show up without touching this.
 * Players can always type a model that isn't listed.
 */
const STARTER: Record<string, string[]> = {
  Nike: [
    'Book 1', 'Book 2', 'JA 1', 'JA 2', 'JA 3', 'KD 16', 'KD 17', 'KD 18', 'LeBron 21', 'LeBron 22',
    'LeBron Witness 8', 'Sabrina 2', 'Sabrina 3', 'G.T. Cut 3', 'G.T. Hustle 3', 'G.T. Jump 2',
    'Giannis Freak 6', 'Kobe 5 Protro', 'Kobe 6 Protro', 'Kobe 8 Protro', 'Precision 7',
  ],
  Jordan: ['Luka 1', 'Luka 2', 'Luka 3', 'Luka 4', 'Tatum 1', 'Tatum 2', 'Tatum 3', 'Zion 3', 'Air Jordan 38', 'Air Jordan 39', 'Air Jordan 40', 'One Take 5'],
  adidas: ['Harden Vol. 8', 'Harden Vol. 9', 'AE 1', 'AE 2', 'Dame 9', 'D.O.N. Issue 6', 'Trae Unlimited 2'],
  PUMA: ['MB.03', 'MB.04', 'All-Pro Nitro 2', 'Scoot Zeros II'],
  'Under Armour': ['Curry 11', 'Curry 12', 'Curry Fox 1', 'Curry Splash 24'],
  'New Balance': ['TWO WXY v4', 'TWO WXY v5', 'Kawhi IV', 'Hesi Low'],
  ANTA: ['KAI 1', 'KAI 2', 'KT 9', 'KT 10'],
  'Li-Ning': ['Way of Wade 11', 'Way of Wade 12', 'Yushuai 18'],
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Model suggestions for a brand matching what's typed so far: players' models (most common first),
 * then the starter list, without repeats. Matches anywhere in the name, ignoring case and spaces.
 */
export function suggestModels(brand: string, query: string, fromPlayers: ShoeModel[], limit = 8): string[] {
  if (!brand.trim()) return []
  const q = query.replace(/\s+/g, '').toLowerCase()
  const starter = Object.entries(STARTER).find(([b]) => same(b, brand))?.[1] ?? []
  const all = [...fromPlayers.filter((m) => same(m.brand, brand)).map((m) => m.model), ...starter]
  const out: string[] = []
  for (const m of all) {
    if (out.length >= limit) break
    if (out.some((o) => same(o, m))) continue
    const key = m.replace(/\s+/g, '').toLowerCase()
    if (q && (!key.includes(q) || key === q)) continue
    out.push(m)
  }
  return out
}

/** A photo ready to upload: a data URL, and whether it has a transparent background. */
export interface ShoePhoto {
  dataUrl: string
  cut: boolean
}

/** Longest side of a stored photo. */
const MAX_SIDE = 800

/**
 * Shrink a photo of a pair for upload, keeping all of it (no cropping). A photo the player already cut out
 * (transparent PNG / WebP) keeps its transparency and is shown like the default shoe; anything else becomes a JPEG.
 */
export async function prepareShoePhoto(file: File): Promise<ShoePhoto> {
  const img = await createImageBitmap(file)
  try {
    const encode = (side: number): ShoePhoto => {
      const k = Math.min(1, side / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.width * k))
      c.height = Math.max(1, Math.round(img.height * k))
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(img, 0, 0, c.width, c.height)
      if (!hasTransparency(ctx.getImageData(0, 0, c.width, c.height).data)) {
        return { dataUrl: c.toDataURL('image/jpeg', 0.85), cut: false }
      }
      // WebP keeps transparency at a fraction of PNG's size; browsers that can't make WebP give PNG instead.
      const webp = c.toDataURL('image/webp', 0.88)
      return { dataUrl: webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png'), cut: true }
    }
    let photo = encode(MAX_SIDE)
    // A big PNG can pass the server's limit (api/action.ts MAX_SHOE_PHOTO): try smaller.
    for (const side of [640, 480]) if (photo.dataUrl.length > 880_000) photo = encode(side)
    if (photo.dataUrl.length > 880_000) throw new Error('photo too large')
    return photo
  } finally {
    img.close()
  }
}

/** Whether a meaningful part of the picture is see-through (not just an anti-aliased edge pixel here and there). */
function hasTransparency(px: Uint8ClampedArray): boolean {
  let clear = 0
  for (let i = 3; i < px.length; i += 4) if (px[i] < 250) clear++
  return clear > px.length / 4 / 100
}
