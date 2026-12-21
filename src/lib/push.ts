import { inAppBrowser } from './auth'
import { isNative } from './native'
/**
 * Web Push on the client: registering public/sw.js, asking for permission and handing this browser's
 * subscription to the server (savePushSubscription / removePushSubscription in api/action.ts).
 *
 * Where it works: Android and desktop browsers directly; iPhone / iPad (iOS 16.4+) only once the app
 * was added to the home screen and opened from there; not inside LINE's in-app browser.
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

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

// The iOS / Android app counts as installed: no "add to home screen" hints there.
export const isStandalone = () =>
  isNative ||
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

export function pushSupport(): PushSupport {
  if (inAppBrowser()) return 'in-app'
  if (isIOS() && !isStandalone()) return 'ios-install'
  if (!PUBLIC_KEY || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  return 'ok'
}

/** Register the service worker and follow its "open this chat" messages. Call once at start-up. */
export function startServiceWorker(): void {
  // The app's WebView has no service workers; native push will come through Capacitor instead.
  if (isNative || !('serviceWorker' in navigator)) return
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

/** Whether this browser currently gets notifications. */
export async function isPushOn(): Promise<boolean> {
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
  const sub = await currentSubscription().catch(() => null)
  if (!sub) return null
  await sub.unsubscribe().catch(() => {})
  return sub.endpoint
}

/** This browser's subscription, to re-save after signing in (it may belong to someone else, or have rotated). */
export async function existingSubscription(): Promise<SubscriptionArgs | null> {
  if (pushSupport() !== 'ok' || Notification.permission !== 'granted') return null
  const sub = await currentSubscription().catch(() => null)
  return sub ? argsOf(sub) : null
}
