import type { Court } from '../types'

/** "台北市大安區辛亥路…" → "大安區, 臺北市" (the same form as the district picker). Falls back to the address. */
export function courtArea(court: Court): string {
  // Google Maps addresses may lead with a postcode and/or 臺灣: "241台灣新北市三重區…"
  const m = court.address.replace(/^\s*\d{3,6}\s*/, '').replace(/^[臺台]灣/, '').match(/^(.{2}[市縣])(.{1,4}?[區鄉鎮市])/)
  return m ? `${m[2]}, ${m[1].replace(/^台/, '臺')}` : court.address
}

/** Google Maps search for the court; opens the app on phones that have it. */
export function mapsUrl(court: Court): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${court.name} ${court.address}`)}`
}

const MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined

// Dark map to match the app: no POI icons, quiet labels.
const DARK_STYLE = [
  'element:geometry|color:0x1f1f1f',
  'element:labels.icon|visibility:off',
  'element:labels.text.fill|color:0x8a8a8a',
  'element:labels.text.stroke|color:0x1a1a1a',
  'feature:poi|element:geometry|color:0x262626',
  'feature:poi.park|element:geometry|color:0x1c2620',
  'feature:road|element:geometry.fill|color:0x333333',
  'feature:road|element:geometry.stroke|color:0x1a1a1a',
  'feature:road.highway|element:geometry.fill|color:0x4a3030',
  'feature:transit|visibility:off',
  'feature:water|element:geometry|color:0x0f1a24',
]

/**
 * A still picture of the map around the court (Maps Static API; the key must have it enabled).
 * width / height are CSS pixels; the image is fetched at 2x. Undefined when no key is set.
 */
export function courtMapImage(court: Court, width: number, height: number, zoom = 16): string | undefined {
  if (!MAPS_KEY) return undefined
  const params = new URLSearchParams({
    center: `${court.lat},${court.lng}`,
    zoom: String(zoom),
    size: `${Math.round(width)}x${Math.round(height)}`,
    scale: '2',
    language: 'zh-TW',
    region: 'TW',
    key: MAPS_KEY,
  })
  for (const s of DARK_STYLE) params.append('style', s)
  return `https://maps.googleapis.com/maps/api/staticmap?${params}`
}
