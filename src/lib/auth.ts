/**
 * LINE and Google sign-in, entirely in the browser.
 *
 * - Google: Google Identity Services (GIS). The button returns an ID token (JWT).
 * - LINE:   LIFF SDK. LINE's plain OAuth flow needs the channel secret for the token
 *           exchange, which must never ship to a browser; LIFF does that part for us.
 *
 * Tokens from both providers are verified server-side (api/_lib/auth/google.ts, api/_lib/auth/line.ts),
 * which also sets an HttpOnly session cookie. The browser only trusts what the server returns.
 *
 * The iOS / Android app signs in differently (no GIS, no LIFF there): see nativeAuth.ts.
 */
import type { AuthProvider } from '../types'
import { apiUrl, isNative } from './native'

export const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || ''
export const LIFF_ID = (import.meta.env.VITE_LIFF_ID as string | undefined)?.trim() || ''

export const googleConfigured = !!GOOGLE_CLIENT_ID
export const lineConfigured = !!LIFF_ID

/* ---------------- helpers ---------------- */

const AUTH_ERROR_KEY = 'hooperally.authError'

/** Remember a sign-in error across the LINE redirect so the login page can show it. */
export function setAuthError(message: string): void {
  sessionStorage.setItem(AUTH_ERROR_KEY, message)
}

export function takeAuthError(): string | null {
  const m = sessionStorage.getItem(AUTH_ERROR_KEY)
  sessionStorage.removeItem(AUTH_ERROR_KEY)
  return m
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`)
    if (existing?.dataset.loaded) return resolve()
    const s = existing ?? document.createElement('script')
    s.src = src
    s.async = true
    s.addEventListener('load', () => {
      s.dataset.loaded = '1'
      resolve()
    })
    s.addEventListener('error', () => reject(new Error('無法載入 ' + src)))
    if (!existing) document.head.appendChild(s)
  })
}

/* ---------------- Google ---------------- */

interface GoogleCredentialResponse {
  credential: string
}
interface GoogleIdApi {
  initialize(o: {
    client_id: string
    callback: (r: GoogleCredentialResponse) => void
    auto_select?: boolean
    cancel_on_tap_outside?: boolean
    use_fedcm_for_prompt?: boolean
  }): void
  renderButton(el: HTMLElement, o: Record<string, unknown>): void
  disableAutoSelect(): void
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdApi } }
  }
}

let googleReady: Promise<GoogleIdApi> | null = null
let googleHandler: (() => void) | null = null
let googleErrorHandler: ((message: string) => void) | null = null

/** Have the server verify the provider's tokens and start a session (sets the session cookie). */
export async function verifyWithServer(provider: AuthProvider, body: Record<string, string | undefined>): Promise<void> {
  const name = provider === 'google' ? 'Google' : provider === 'apple' ? 'Apple' : 'LINE'
  const res = await fetch(apiUrl(`/api/auth/${provider}`), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  }).catch(() => null)
  const data = (await res?.json().catch(() => ({}))) as { ok?: boolean; error?: string }
  if (!res?.ok || !data?.ok) throw new Error(data?.error || `${name} 登入失敗，請稍後再試`)
}

function loadGoogle(): Promise<GoogleIdApi> {
  googleReady ??= loadScript('https://accounts.google.com/gsi/client').then(() => {
    const api = window.google!.accounts.id
    api.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: ({ credential }) => {
        verifyWithServer('google', { credential }).then(
          () => googleHandler?.(),
          (e: Error) => googleErrorHandler?.(e.message),
        )
      },
    })
    return api
  })
  return googleReady
}

/**
 * Render Google's official "Sign in with Google" button into `el`.
 * Google requires its own button for this flow; we only pick theme/shape/size.
 */
export async function renderGoogleButton(
  el: HTMLElement,
  onSignIn: () => void,
  onError: (message: string) => void,
  /** 'icon': Google's round G-only button (for the round login icons) instead of the wide one. */
  kind: 'standard' | 'icon' = 'standard',
): Promise<void> {
  googleHandler = onSignIn
  googleErrorHandler = onError
  const api = await loadGoogle()
  el.innerHTML = ''
  api.renderButton(el, kind === 'icon'
    ? { type: 'icon', theme: 'outline', shape: 'circle', size: 'large', locale: 'zh-TW' }
    : {
        type: 'standard',
        theme: 'outline',
        shape: 'pill',
        size: 'large',
        text: 'signin_with',
        logo_alignment: 'left',
        locale: 'zh-TW',
        width: Math.min(400, Math.max(200, Math.floor(el.getBoundingClientRect().width))),
      })
}

/* ---------------- LINE (LIFF) ---------------- */

type Liff = typeof import('@line/liff').default
let liffReady: Promise<Liff> | null = null
/** Set once liff.init() has finished, so a tap can call liff.login() without waiting. */
let liffLoaded: Liff | null = null

/** How long to wait for the LIFF SDK before giving up, so a stuck init never leaves a blank page. */
const LIFF_TIMEOUT_MS = 10_000

function loadLiff(): Promise<Liff> {
  // Imported on demand so the SDK only downloads for people who use LINE login.
  liffReady ??= Promise.race([
    import('@line/liff').then(async ({ default: liff }) => {
      await liff.init({ liffId: LIFF_ID })
      liffLoaded = liff
      return liff
    }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('LINE 登入載入逾時，請重新整理，或改用 Safari / Chrome 開啟')), LIFF_TIMEOUT_MS),
    ),
  ])
  // Let a later attempt try again instead of reusing a failed load.
  liffReady.catch(() => {
    liffReady = null
  })
  return liffReady
}

/**
 * Load LIFF ahead of time (call when the login screen shows). Then the LINE button can redirect
 * within the tap itself: iOS / Android only hand the LINE login URL to the LINE app (auto login)
 * for user-initiated navigation, not for a redirect made after async work.
 */
export function prepareLine(): void {
  if (lineConfigured && !isNative) loadLiff().catch(() => {})
}

/**
 * Running as an app added to the iPhone / iPad home screen. LINE login is hidden there: after the
 * LINE app approves, iOS always reopens the page in Safari, never in the home-screen app, so the
 * app itself would stay signed out. Bring it back once there is a native app.
 */
export function isIosHomeScreenApp(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return ios && ((navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches)
}

/** Opened inside LINE / Facebook / Instagram instead of a real browser. */
export function inAppBrowser(): 'line' | 'other' | null {
  const ua = navigator.userAgent
  if (/\bLine\//i.test(ua)) return 'line'
  if (/FBAN|FBAV|Instagram/i.test(ua)) return 'other'
  return null
}

/** This page's URL with LINE's flag to reopen it in the phone's default browser. */
export function externalBrowserUrl(): string {
  const u = new URL(location.href)
  u.searchParams.set('openExternalBrowser', '1')
  return u.toString()
}

/** True when this page load is LINE redirecting back after login, or the app runs inside LINE. */
export function shouldResumeLine(): boolean {
  if (!lineConfigured || isNative) return false
  const q = new URLSearchParams(location.search)
  return q.has('liffClientId') || q.has('liff.state') || (q.has('code') && q.has('state')) || /\bLine\//i.test(navigator.userAgent)
}

/** Sign in to our server with LIFF's tokens. False when not logged in to LINE yet. */
async function lineSignIn(liff: Liff): Promise<boolean> {
  if (!liff.isLoggedIn()) return false
  try {
    await verifyWithServer('line', {
      idToken: liff.getIDToken() ?? undefined,
      accessToken: liff.getAccessToken() ?? undefined,
    })
    return true
  } catch (e) {
    // Stale or rejected tokens: drop them so the next attempt starts a fresh LINE login.
    if (!liff.isInClient()) liff.logout()
    throw e
  }
}

/** Finish a LINE login after the redirect back (or inside the LINE app). */
export async function resumeLine(): Promise<boolean> {
  const liff = await loadLiff()
  const id = await lineSignIn(liff)
  // Drop ?code=…&state=… from the address bar.
  if (location.search) history.replaceState(null, '', location.pathname + location.hash)
  return id
}

/** Start LINE login. Usually navigates away to LINE and comes back (see resumeLine). */
export async function startLineLogin(): Promise<boolean> {
  // Already loaded: redirect right now, still inside the tap (liff.login() is synchronous).
  if (liffLoaded && !liffLoaded.isLoggedIn()) {
    liffLoaded.login({ redirectUri: location.origin + location.pathname })
    return false
  }
  const liff = await loadLiff()
  if (liff.isLoggedIn()) return lineSignIn(liff)
  liff.login({ redirectUri: location.origin + location.pathname })
  return false
}

/* ---------------- sign out ---------------- */

/**
 * Sign the active account out of this device. Other accounts signed in here (多帳號) stay, and the
 * server makes the next one active: resolves to its id, or null when none is left.
 */
export async function providerSignOut(provider: AuthProvider): Promise<string | null> {
  const res = await fetch(apiUrl('/api/auth/logout'), { method: 'POST', credentials: 'same-origin' }).catch(() => null)
  const { next } = ((await res?.json().catch(() => null)) ?? {}) as { next?: string | null }
  await forgetProvider(provider)
  return next ?? null
}

/**
 * Drop Google's / LINE's own sign-in on this page, so the next login there can pick another account
 * (signing out, or adding an account) instead of coming straight back as this one.
 */
export async function forgetProvider(provider: AuthProvider): Promise<void> {
  // The app never loads Google's or LINE's web SDKs; the server session was all there was.
  if (isNative) return
  if (provider === 'google' && googleReady) {
    ;(await googleReady).disableAutoSelect()
  }
  if (provider === 'line' && lineConfigured) {
    try {
      const liff = await loadLiff()
      if (liff.isLoggedIn()) liff.logout()
    } catch {
      /* already signed out of LINE */
    }
  }
}
