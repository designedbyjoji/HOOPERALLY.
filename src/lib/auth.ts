/**
 * LINE and Google sign-in, entirely in the browser.
 *
 * - Google: Google Identity Services (GIS). The button returns an ID token (JWT).
 * - LINE:   LIFF SDK. LINE's plain OAuth flow needs the channel secret for the token
 *           exchange, which must never ship to a browser; LIFF does that part for us.
 *
 * Tokens from both providers are verified server-side (api/auth/google.ts, api/auth/line.ts),
 * which also sets an HttpOnly session cookie. The browser only trusts what the server returns.
 */
import type { AuthProvider } from '../types'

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
async function verifyWithServer(provider: AuthProvider, body: Record<string, string | undefined>): Promise<void> {
  const name = provider === 'google' ? 'Google' : 'LINE'
  const res = await fetch(`/api/auth/${provider}`, {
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
): Promise<void> {
  googleHandler = onSignIn
  googleErrorHandler = onError
  const api = await loadGoogle()
  el.innerHTML = ''
  api.renderButton(el, {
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
  if (!lineConfigured) return
  loadLiff().catch(() => {})
  if (isIosHomeScreenApp()) openHandoff().then((id) => { handoffReady = id }, () => {})
}

/* ---- LINE from the iPhone home-screen app ----
 * After the LINE app approves, iOS opens the return URL in Safari, not in the home-screen app,
 * and the two don't share cookies. So the app opens a handoff (api/auth/handoff.ts) whose id rides
 * in the return URL; Safari, once signed in, confirms it; the app then claims a session of its own.
 */

const HANDOFF_KEY = 'hooperally.lineHandoff'
const HANDOFF_DONE_KEY = 'hooperally.handoffToComplete'
const HANDOFF_TTL_MS = 10 * 60_000

/** Running as an app added to the iPhone / iPad home screen. */
export function isIosHomeScreenApp(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return ios && ((navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches)
}

let openedHandoff: Promise<string> | null = null
let openedAt = 0
/** A fresh handoff id for this login screen (the server keeps its secret in this app's cookie). */
function openHandoff(): Promise<string> {
  // the server drops handoffs after 10 minutes: open a new one well before that
  if (openedHandoff && Date.now() - openedAt > HANDOFF_TTL_MS - 2 * 60_000) forgetHandoff()
  openedAt ||= Date.now()
  openedHandoff ??= fetch('/api/auth/handoff', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ op: 'start' }),
  }).then(async (r) => {
    const d = (await r.json().catch(() => ({}))) as { id?: string }
    if (!r.ok || !d.id) throw new Error('LINE 登入準備失敗，請稍後再試')
    return d.id
  })
  openedHandoff.catch(forgetHandoff)
  return openedHandoff
}
let handoffReady: string | null = null
/** The next LINE login opens a new handoff (this one is used up, expired or cancelled). */
function forgetHandoff(): void {
  openedHandoff = null
  handoffReady = null
  openedAt = 0
}

/** The handoff this app is waiting on, if any (survives the app being closed while in LINE). */
export function pendingHandoff(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(HANDOFF_KEY) || 'null') as { id: string; at: number } | null
    if (v && Date.now() - v.at < HANDOFF_TTL_MS) return v.id
  } catch {
    /* ignore */
  }
  localStorage.removeItem(HANDOFF_KEY)
  return null
}
export function cancelHandoff(): void {
  localStorage.removeItem(HANDOFF_KEY)
  forgetHandoff()
}

/**
 * Ask the server whether Safari has passed LINE's answer back. When it has, this reloads the app
 * with LINE's return query, so LIFF (which holds the PKCE verifier here) finishes the login.
 */
export async function claimHandoff(id: string): Promise<'done' | 'pending'> {
  let r: Response
  try {
    r = await fetch('/api/auth/handoff', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ op: 'claim', id }),
    })
  } catch {
    // No answer (offline, or cut off while iOS switches to the LINE app): keep waiting, ask again later.
    return 'pending'
  }
  if (r.status >= 500 || r.status === 429) return 'pending' // a passing server hiccup
  const d = (await r.json().catch(() => ({}))) as { ok?: boolean; pending?: boolean; payload?: string; error?: string }
  if (r.ok && d.ok && d.payload) {
    cancelHandoff()
    location.replace(location.origin + location.pathname + d.payload)
    return 'done'
  }
  if (r.ok && d.pending) return 'pending'
  if (r.status === 410 || r.status === 400) cancelHandoff()
  throw new Error(d.error || 'LINE 登入失敗，請稍後再試')
}

/**
 * Safari, opened by LINE for a login that started in the home-screen app (?handoff=… in the URL).
 * Don't sign in here: keep LINE's return query for the app and clean the address bar. True if so.
 * Call before anything else reads the URL (it decides whether to show HandoffPage).
 */
export function captureHandoffReturn(): boolean {
  const q = new URLSearchParams(location.search)
  const id = q.get('handoff')
  if (!id || isIosHomeScreenApp()) return false
  q.delete('handoff')
  sessionStorage.setItem(HANDOFF_DONE_KEY, JSON.stringify({ id, payload: '?' + q.toString() }))
  history.replaceState(null, '', location.pathname + '#/handoff')
  return true
}

/** In Safari: the handoff waiting for the person to confirm, if any. */
export function handoffToComplete(): { id: string; payload: string } | null {
  try {
    return JSON.parse(sessionStorage.getItem(HANDOFF_DONE_KEY) || 'null')
  } catch {
    return null
  }
}
export function dropHandoffToComplete(): void {
  sessionStorage.removeItem(HANDOFF_DONE_KEY)
}
export async function completeHandoff(h: { id: string; payload: string }): Promise<void> {
  const r = await fetch('/api/auth/handoff', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ op: 'complete', id: h.id, payload: h.payload }),
  })
  const d = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string }
  if (!r.ok || !d.ok) throw new Error(d.error || '無法完成登入，請稍後再試')
  sessionStorage.removeItem(HANDOFF_DONE_KEY)
}

/** A 4-digit code shown in both the app and Safari, so people can see the two belong together. */
export async function handoffCode(id: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)))
  return String(((d[0] << 16) | (d[1] << 8) | d[2]) % 10000).padStart(4, '0')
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
  if (!lineConfigured) return false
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
  const homeScreen = isIosHomeScreenApp()
  const returnUrl = () => {
    const base = location.origin + location.pathname
    if (!homeScreen || !handoffReady) return base
    localStorage.setItem(HANDOFF_KEY, JSON.stringify({ id: handoffReady, at: Date.now() }))
    return `${base}?handoff=${encodeURIComponent(handoffReady)}`
  }
  // Already loaded: redirect right now, still inside the tap (liff.login() is synchronous).
  if (liffLoaded && !liffLoaded.isLoggedIn() && (!homeScreen || (handoffReady && Date.now() - openedAt < HANDOFF_TTL_MS - 2 * 60_000))) {
    liffLoaded.login({ redirectUri: returnUrl() })
    return false
  }
  const liff = await loadLiff()
  if (liff.isLoggedIn()) return lineSignIn(liff)
  if (homeScreen) handoffReady = await openHandoff()
  liff.login({ redirectUri: returnUrl() })
  return false
}

/* ---------------- sign out ---------------- */

export async function providerSignOut(provider: AuthProvider): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {})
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
