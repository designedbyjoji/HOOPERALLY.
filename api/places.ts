/**
 * POST /api/places — Google place search for the iOS / Android app. Signed-in players only.
 *
 * The website calls the Places API straight from the browser with the Maps key, which only answers
 * requests whose Referer is hooperally.com. The app's WebView (capacitor://localhost) sends no
 * Referer at all, so the app asks here instead and this sends the request on as the site.
 *
 *   { op: 'autocomplete', input, sessionToken, near: { lat, lng } }  → Google's autocomplete answer
 *   { op: 'details', placeId, sessionToken }                         → Google's place answer
 */
import { json, readSession } from './_lib/session.js'

const SITE = 'https://hooperally.com/'

export async function POST(request: Request): Promise<Response> {
  if (!(await readSession(request))) return json({ error: '尚未登入' }, { status: 401 })
  const key = process.env.VITE_GOOGLE_MAPS_API_KEY
  if (!key) return json({ error: '地點搜尋尚未設定' }, { status: 503 })

  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null)
  const sessionToken = str(b?.sessionToken, 100)
  if (!b || !sessionToken) return json({ error: '請求格式錯誤' }, { status: 400 })

  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, Referer: SITE }
  let res: Response
  if (b.op === 'autocomplete') {
    const input = str(b.input, 200)
    const near = b.near as { lat?: unknown; lng?: unknown } | undefined
    const lat = Number(near?.lat), lng = Number(near?.lng)
    if (!input || !Number.isFinite(lat) || !Number.isFinite(lng)) return json({ error: '請求格式錯誤' }, { status: 400 })
    res = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        input,
        sessionToken,
        languageCode: 'zh-TW',
        regionCode: 'tw',
        includedRegionCodes: ['tw'],
        locationBias: { circle: { center: { latitude: lat, longitude: lng }, radius: 30000 } },
      }),
    })
  } else if (b.op === 'details') {
    const placeId = str(b.placeId, 300)
    if (!placeId) return json({ error: '請求格式錯誤' }, { status: 400 })
    res = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=zh-TW&regionCode=tw&sessionToken=${encodeURIComponent(sessionToken)}`,
      { headers: { ...headers, 'X-Goog-FieldMask': 'id,displayName,formattedAddress,location' } },
    )
  } else {
    return json({ error: '請求格式錯誤' }, { status: 400 })
  }

  if (!res.ok) console.error('places', res.status, (await res.text()).slice(0, 300))
  return res.ok ? json(await res.json()) : json({ error: 'Google 地點搜尋失敗' }, { status: res.status === 403 ? 403 : 502 })
}
