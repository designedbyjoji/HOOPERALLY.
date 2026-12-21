/**
 * Search any place on Google Maps (Places API (New), called from the browser with the Maps key),
 * so a player can pick the court they really play at, not only the ones we listed.
 * A picked place is saved as a court on the server (addPlace) and from then on is a court like any other.
 */
import { useEffect, useRef, useState } from 'react'
import { apiUrl, isNative } from './native'

const KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined
export const placesConfigured = !!KEY

export interface PlaceSuggestion {
  placeId: string
  name: string
  /** Rest of the address, e.g. "臺北市大安區羅斯福路四段". */
  detail: string
}

export interface PlaceDetails {
  placeId: string
  name: string
  address: string
  lat: number
  lng: number
}

class PlacesError extends Error {}

function fail(status: number): never {
  throw new PlacesError(status === 403 ? '地點搜尋尚未啟用（Places API）' : '地點搜尋失敗，請稍後再試')
}

/**
 * In the iOS / Android app the request goes through our server (api/places.ts): the Maps key only
 * answers requests from hooperally.com, and the app's WebView sends no Referer.
 */
async function viaServer<T>(body: Record<string, unknown>, signal?: AbortSignal | null): Promise<T> {
  const res = await fetch(apiUrl('/api/places'), {
    method: 'POST',
    signal,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) fail(res.status)
  return (await res.json()) as T
}

async function call<T>(url: string, init: RequestInit, fieldMask?: string): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': KEY ?? '',
      ...(fieldMask ? { 'X-Goog-FieldMask': fieldMask } : {}),
    },
  })
  if (!res.ok) fail(res.status)
  return (await res.json()) as T
}

async function autocomplete(input: string, sessionToken: string, near: { lat: number; lng: number }, signal: AbortSignal): Promise<PlaceSuggestion[]> {
  type R = { suggestions?: { placePrediction?: { placeId: string; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } }; text?: { text: string } } }[] }
  const r = isNative ? await viaServer<R>({ op: 'autocomplete', input, sessionToken, near }, signal) : await call<R>('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    signal,
    body: JSON.stringify({
      input,
      sessionToken,
      languageCode: 'zh-TW',
      regionCode: 'tw',
      includedRegionCodes: ['tw'],
      locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 30000 } },
    }),
  })
  return (r.suggestions ?? []).flatMap((s) => {
    const p = s.placePrediction
    if (!p) return []
    return [{
      placeId: p.placeId,
      name: p.structuredFormat?.mainText?.text ?? p.text?.text ?? '',
      detail: cleanAddress(p.structuredFormat?.secondaryText?.text ?? ''),
    }]
  })
}

export async function placeDetails(placeId: string, sessionToken: string): Promise<PlaceDetails> {
  type R = { id: string; displayName?: { text: string }; formattedAddress?: string; location?: { latitude: number; longitude: number } }
  const r = isNative ? await viaServer<R>({ op: 'details', placeId, sessionToken }) : await call<R>(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=zh-TW&regionCode=tw&sessionToken=${encodeURIComponent(sessionToken)}`,
    { method: 'GET' },
    'id,displayName,formattedAddress,location',
  )
  if (!r.location || !r.displayName) throw new PlacesError('讀不到這個地點的位置')
  return {
    placeId: r.id,
    name: r.displayName.text,
    address: cleanAddress(r.formattedAddress ?? ''),
    lat: r.location.latitude,
    lng: r.location.longitude,
  }
}

/** "106台灣臺北市大安區…" → "臺北市大安區…" */
export function cleanAddress(a: string): string {
  return a.replace(/^\d{3,6}/, '').replace(/^(台灣|臺灣)/, '').trim()
}

const newToken = () => crypto.randomUUID()

/**
 * Google suggestions for what the user typed (debounced; at least 2 characters).
 * `take` turns a suggestion into its details and starts a new billing session.
 */
export function usePlaceSearch(query: string, near: { lat: number; lng: number }) {
  // the answer for one query; while it is for an older query we're still loading
  const [found, setFound] = useState<{ q: string; results: PlaceSuggestion[]; error: string }>({ q: '', results: [], error: '' })
  const token = useRef(newToken())
  const q = query.trim()
  const on = !!KEY && [...q].length >= 2

  useEffect(() => {
    if (!on) return
    const ctrl = new AbortController()
    const t = window.setTimeout(() => {
      autocomplete(q, token.current, near, ctrl.signal)
        .then((results) => setFound({ q, results, error: '' }))
        .catch((e: Error) => { if (e.name !== 'AbortError') setFound({ q, results: [], error: e.message }) })
    }, 300)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
    // near is only a bias; don't search again when it changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, on])

  const fresh = on && found.q === q
  const results = fresh ? found.results : []
  const error = fresh ? found.error : ''
  const loading = on && !fresh

  const take = async (s: PlaceSuggestion): Promise<PlaceDetails> => {
    const d = await placeDetails(s.placeId, token.current)
    token.current = newToken()
    // Google's full zh-TW address comes back jumbled ("號, No. 38-1羅斯福路…臺北市100");
    // the suggestion's second line ("臺北市中正區…羅斯福路四段") reads properly, so keep that.
    return /^.{2}[市縣]/.test(s.detail) ? { ...d, address: s.detail } : d
  }

  return { results, loading, error, take }
}
