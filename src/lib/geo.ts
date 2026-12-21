import { Geolocation } from '@capacitor/geolocation'
import { isNative } from './native'
import type { UserLocation } from './store'

export const GPS_LABEL = '目前位置'

/** The last position we got, so the map can start there before the phone answers again. */
const LAST_FIX_KEY = 'hooperally.lastFix'
const LAST_FIX_MAX_AGE = 30 * 60 * 1000

function remember(l: UserLocation) {
  try {
    localStorage.setItem(LAST_FIX_KEY, JSON.stringify({ lat: l.lat, lng: l.lng, at: Date.now() }))
  } catch { /* private mode: just don't remember */ }
}

function lastFix(): UserLocation | null {
  try {
    const f = JSON.parse(localStorage.getItem(LAST_FIX_KEY) ?? 'null') as { lat: number; lng: number; at: number } | null
    return f && Date.now() - f.at < LAST_FIX_MAX_AGE ? { label: GPS_LABEL, lat: f.lat, lng: f.lng } : null
  } catch {
    return null
  }
}

/**
 * One reading of the device's position (the phone or browser asks for permission the first time).
 * `precise` waits for GPS, which can take several seconds; without it the answer comes from Wi-Fi and
 * cell towers, usually within a second. Rejects if refused or unavailable.
 */
function readPosition(precise: boolean): Promise<UserLocation> {
  const options = { timeout: precise ? 15000 : 6000, maximumAge: precise ? 30000 : 120000, enableHighAccuracy: precise }
  // In the app, ask through iOS / Android itself: the WebView's own geolocation would put up a second
  // "localhost wants your location" prompt on every launch.
  const read: Promise<{ coords: { latitude: number; longitude: number } }> = isNative
    ? Geolocation.getCurrentPosition(options)
    : new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('unsupported'))
      navigator.geolocation.getCurrentPosition(resolve, reject, options)
    })
  return read.then((p) => {
    const l = { label: GPS_LABEL, lat: p.coords.latitude, lng: p.coords.longitude }
    remember(l)
    return l
  })
}

/** The device's precise position. Rejects if refused or unavailable. */
export const currentPosition = () => readPosition(true)

/**
 * The device's position as soon as we have any of it, then better: the last position we got (if recent),
 * a quick Wi-Fi / cell reading, then the GPS one. `onFix` is called each time; `onFail` only if no
 * reading came at all. Returns a function that stops further calls.
 * The two readings run one after the other: asked at once, the phone would put up its prompt twice.
 */
export function followPosition(onFix: (l: UserLocation) => void, onFail?: () => void): () => void {
  let live = true
  let got = false
  const fix = (l: UserLocation) => {
    got = true
    if (live) onFix(l)
  }
  const cached = lastFix()
  if (cached) fix(cached)
  readPosition(false)
    .then(fix, () => {})
    .then(() => (live ? readPosition(true) : null))
    .then((l) => { if (l) fix(l) })
    .catch(() => { if (live && !got) onFail?.() })
  return () => { live = false }
}

/** False once the user has blocked location for this site, so we don't keep asking. */
export async function mayAskForPosition(): Promise<boolean> {
  if (isNative) {
    try {
      return (await Geolocation.checkPermissions()).location !== 'denied'
    } catch {
      return false // location services are off for the whole phone
    }
  }
  if (!navigator.geolocation) return false
  try {
    const s = await navigator.permissions?.query({ name: 'geolocation' as PermissionName })
    return s?.state !== 'denied'
  } catch {
    return true
  }
}
