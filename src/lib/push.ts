import { PushNotifications } from '@capacitor/push-notifications'
import { inAppBrowser } from './auth'
import { isNative, platform } from './native'
/**
 * Notifications on the client, handed to the server with savePushSubscription / removePushSubscription
 * (api/action.ts).
 *
 * In a browser: Web Push through public/sw.js. Works on Android and desktop browsers directly; on
 * iPhone / iPad (iOS 16.4+) only once the site was added to the home screen; not in LINE's browser.
 *
 * In the iOS app: the WebView has no Web Push, so the phone's own push (APNs) through
 * @capacitor/push-notifications. Its device token is saved as the endpoint "apns:<token>" with empty
 * keys, and api/_lib/push.ts sends those through APNs. The Android app has no Firebase set up yet.
 */

const PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export type PushSupport =
  | 'ok'
  /** iPhone / iPad in Safari: notifications need the app on the home screen first. */
  | 'ios-install'
  /** LINE (or another app's) built-in browser. */
  | 'in-app'
  /** Browser without Web Push, or the server has no VAPID key. */
  | 'unsupported'
  /** The Android app: no Firebase (google-services.json) yet, so no notifications there. */
  | 'android-app'

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

// The iOS / Android app counts as installed: no "add to home screen" hints there.
export const isStandalone = () =>
  isNative ||
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

export function pushSupport(): PushSupport {
  if (isNative) return platform === 'ios' ? 'ok' : 'android-app'
  if (inAppBrowser()) return 'in-app'
  if (isIOS() && !isStandalone()) return 'ios-install'
  if (!PUBLIC_KEY || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  return 'ok'
}

/** A tapped notification in the app: the page to open, and the account it was for (多帳號). */
export interface TappedPush {
  hash: string
  account?: string
}

// The tap can come before the app has signed in (launched by it): kept until the store takes it.
let tapped: TappedPush | null = null
let onTapped: ((t: TappedPush) => void) | null = null

function openTapped(t: TappedPush) {
  if (onTapped) onTapped(t)
  else tapped = t
}

/** The store's handler for tapped notifications (it switches account first if needed). Gets one already waiting at once. */
export function handleTappedPush(f: ((t: TappedPush) => void) | null): void {
  onTapped = f
  if (f && tapped) {
    const t = tapped
    tapped = null
    f(t)
  }
}

/** Register the service worker and follow its "open this chat" messages. Call once at start-up. */
export function startServiceWorker(): void {
  // The app's WebView has no service workers: there, tapping a notification is reported by the plugin.
  if (isNative) {
    if (platform !== 'ios') return
    PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
      const data = a.notification.data as { url?: string; account?: string } | undefined
      const hash = data?.url?.split('#')[1]
      if (hash) openTapped({ hash, account: data?.account })
    }).catch(() => {})
    return
  }
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/sw.js').catch(() => {})
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent<{ type?: string; url?: string }>) => {
    if (e.data?.type !== 'open' || !e.data.url) return
    const url = new URL(e.data.url, location.origin)
    if (url.origin === location.origin) location.hash = url.hash
  })
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'ok') return null
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ?? null
}

// ---- The iOS app (APNs) ----

/** The device token this phone last saved, so the switch shows on (and signing out knows what to drop). */
const NATIVE_TOKEN_KEY = 'hooperally.apnsToken'
const APNS_PREFIX = 'apns:'

/** Ask iOS for this phone's device token. register() answers with a 'registration' or 'registrationError' event. */
async function nativeToken(): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const handles: Promise<{ remove: () => Promise<void> }>[] = []
    const done = (f: () => void) => {
      clearTimeout(timer)
      handles.forEach((h) => h.then((x) => x.remove()).catch(() => {}))
      f()
    }
    const timer = setTimeout(() => done(() => reject(new Error('timeout'))), 15000)
    handles.push(PushNotifications.addListener('registration', (t) => done(() => resolve(t.value))))
    handles.push(PushNotifications.addListener('registrationError', (e) => done(() => reject(new Error(e.error)))))
    PushNotifications.register().catch((e) => done(() => reject(e)))
  })
}

const nativeArgs = (token: string): SubscriptionArgs => ({ endpoint: APNS_PREFIX + token, p256dh: '', auth: '' })

async function subscribeNative(): Promise<{ ok: true; value: SubscriptionArgs } | { ok: false; error: string }> {
  let perm = await PushNotifications.checkPermissions()
  if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await PushNotifications.requestPermissions()
  if (perm.receive !== 'granted') {
    return { ok: false, error: perm.receive === 'denied' ? '通知已被關閉，請到 iPhone「設定」>「HOOPERALLY.」>「通知」中允許' : '尚未允許通知' }
  }
  try {
    const token = await nativeToken()
    localStorage.setItem(NATIVE_TOKEN_KEY, token)
    return { ok: true, value: nativeArgs(token) }
  } catch {
    return { ok: false, error: '開啟通知失敗，請稍後再試' }
  }
}

// ---- Both ----

/** Whether this browser / phone currently gets notifications. */
export async function isPushOn(): Promise<boolean> {
  if (isNative) {
    if (platform !== 'ios' || !localStorage.getItem(NATIVE_TOKEN_KEY)) return false
    return (await PushNotifications.checkPermissions()).receive === 'granted'
  }
  return Notification.permission === 'granted' && (await currentSubscription().catch(() => null)) !== null
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

export interface SubscriptionArgs {
  endpoint: string
  p256dh: string
  auth: string
}

function argsOf(sub: PushSubscription): SubscriptionArgs {
  const json = sub.toJSON()
  return { endpoint: sub.endpoint, p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' }
}

/**
 * Ask for permission (call it from a tap: iOS refuses otherwise) and subscribe this browser.
 * Resolves to the subscription to save, or to why it couldn't.
 */
export async function subscribePush(): Promise<{ ok: true; value: SubscriptionArgs } | { ok: false; error: string }> {
  if (pushSupport() !== 'ok') return { ok: false, error: '這個瀏覽器不支援推播通知' }
  if (isNative) return subscribeNative()
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    return { ok: false, error: permission === 'denied' ? '通知已被封鎖，請到瀏覽器或手機設定中允許 HOOPERALLY. 傳送通知' : '尚未允許通知' }
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY!) }))
    return { ok: true, value: argsOf(sub) }
  } catch {
    return { ok: false, error: '開啟通知失敗，請稍後再試' }
  }
}

/** Stop notifications on this browser. Resolves to the endpoint the server should forget, if there was one. */
export async function unsubscribePush(): Promise<string | null> {
  if (isNative) {
    // The phone keeps its token (iOS hands out the same one again); the server just stops sending to it.
    const token = localStorage.getItem(NATIVE_TOKEN_KEY)
    localStorage.removeItem(NATIVE_TOKEN_KEY)
    return token ? APNS_PREFIX + token : null
  }
  const sub = await currentSubscription().catch(() => null)
  if (!sub) return null
  await sub.unsubscribe().catch(() => {})
  return sub.endpoint
}

/** This browser's subscription, to re-save after signing in (it may belong to someone else, or have rotated). */
export async function existingSubscription(): Promise<SubscriptionArgs | null> {
  if (isNative) {
    // Only if notifications were turned on here: the token may have changed, or this is another account now.
    if (platform !== 'ios' || !localStorage.getItem(NATIVE_TOKEN_KEY)) return null
    if ((await PushNotifications.checkPermissions()).receive !== 'granted') return null
    const token = await nativeToken()
    localStorage.setItem(NATIVE_TOKEN_KEY, token)
    return nativeArgs(token)
  }
  if (pushSupport() !== 'ok' || Notification.permission !== 'granted') return null
  const sub = await currentSubscription().catch(() => null)
  return sub ? argsOf(sub) : null
}
