import type { UserLocation } from './store'

export const GPS_LABEL = '目前位置'

/** The device's position (the browser asks for permission the first time). Rejects if refused or unavailable. */
export function currentPosition(): Promise<UserLocation> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('unsupported'))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ label: GPS_LABEL, lat: p.coords.latitude, lng: p.coords.longitude }),
      reject,
      { timeout: 10000, maximumAge: 60000, enableHighAccuracy: true },
    )
  })
}

/** False once the user has blocked location for this site, so we don't keep asking. */
export async function mayAskForPosition(): Promise<boolean> {
  if (!navigator.geolocation) return false
  try {
    const s = await navigator.permissions?.query({ name: 'geolocation' as PermissionName })
    return s?.state !== 'denied'
  } catch {
    return true
  }
}
