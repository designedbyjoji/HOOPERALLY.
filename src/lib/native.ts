import { Capacitor } from '@capacitor/core'

/**
 * Running inside the iOS / Android app (Capacitor) rather than a browser.
 *
 * In the app the page is served from capacitor://localhost (iOS) or https://localhost (Android),
 * so relative /api calls and location.origin no longer point at hooperally.com.
 */
export const isNative = Capacitor.isNativePlatform()

/** The public website: used for the API in the app and for every link that leaves the device. */
export const SITE_ORIGIN = 'https://hooperally.com'

/** Where /api lives: same origin on the web, the live site in the app. */
export const apiUrl = (path: string) => (isNative ? SITE_ORIGIN + path : path)

/** Origin for links people share (QR codes, share sheets). */
export const shareOrigin = () => (isNative ? SITE_ORIGIN : window.location.origin)
