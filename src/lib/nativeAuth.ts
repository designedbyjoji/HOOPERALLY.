/**
 * Sign-in inside the iOS / Android app. The website's flows don't work there: Google refuses its
 * button in an embedded WebView, and LIFF can only send people back to a web page.
 *
 * - Google, LINE: OAuth authorization code + PKCE in the phone's system login sheet
 *   (ASWebAuthenticationSession on iOS, Custom Tabs on Android). The provider redirects to
 *   https://hooperally.com/api/auth/app-return, which bounces to hooperally://auth?code=…, where the
 *   sheet hands the result back to us. The server redeems the code with the client secret
 *   (api/_lib/auth/google.ts, api/_lib/auth/line.ts); our PKCE verifier proves the code is ours.
 * - Apple (iOS only): the native Sign in with Apple sheet; the server checks Apple's identity token
 *   (api/_lib/auth/apple.ts).
 *
 * Every path ends with the server setting the session cookie, as on the website.
 */
import type { SocialLoginPlugin } from '@capgo/capacitor-social-login'
import { GOOGLE_CLIENT_ID, LIFF_ID, verifyWithServer } from './auth'
import { APP_SCHEME, SITE_ORIGIN } from './native'

/** Thrown when the person closed the login sheet: not an error worth a message. */
export class LoginCancelled extends Error {
  constructor() {
    super('cancelled')
  }
}

const APP_RETURN = SITE_ORIGIN + '/api/auth/app-return'
const APPLE_BUNDLE_ID = 'com.hooperally.app'
/** A LIFF ID is "<channelId>-<suffix>"; LINE Login uses the channel ID as the OAuth client ID. */
const LINE_CHANNEL_ID = LIFF_ID.split('-')[0]

let plugin: Promise<SocialLoginPlugin> | null = null
const socialLogin = () => (plugin ??= import('@capgo/capacitor-social-login').then((m) => m.SocialLogin))

/* ---------------- PKCE ---------------- */

function randomString(bytes: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)))
}

function base64url(data: Uint8Array): string {
  let s = ''
  for (const b of data) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/* ---------------- Google / LINE ---------------- */

type CodeProvider = 'google' | 'line'

function authorizeUrl(provider: CodeProvider, state: string, challenge: string): string {
  const common = {
    response_type: 'code',
    redirect_uri: APP_RETURN,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }
  if (provider === 'google') {
    return (
      'https://accounts.google.com/o/oauth2/v2/auth?' +
      new URLSearchParams({ ...common, client_id: GOOGLE_CLIENT_ID, scope: 'openid email profile', prompt: 'select_account' })
    )
  }
  return 'https://access.line.me/oauth2/v2.1/authorize?' + new URLSearchParams({ ...common, client_id: LINE_CHANNEL_ID, scope: 'openid profile' })
}

const isCancel = (e: unknown) => {
  const err = e as { code?: string; message?: string }
  return err?.code === 'USER_CANCELLED' || /cancel/i.test(err?.message ?? '')
}

async function codeLogin(provider: CodeProvider): Promise<void> {
  const name = provider === 'google' ? 'Google' : 'LINE'
  const state = randomString(16)
  const codeVerifier = randomString(48)
  const challenge = base64url(await sha256(codeVerifier))

  let callbackURL: string
  try {
    ;({ callbackURL } = await (await socialLogin()).openAuthSession({
      url: authorizeUrl(provider, state, challenge),
      callbackURLScheme: APP_SCHEME,
    }))
  } catch (e) {
    if (isCancel(e)) throw new LoginCancelled()
    throw new Error(`無法開啟 ${name} 登入，請稍後再試`)
  }

  // hooperally://auth?code=…&state=…  (or ?error=… when the person declined)
  const q = new URL(callbackURL.replace(`${APP_SCHEME}://`, 'https://app.invalid/')).searchParams
  const code = q.get('code')
  if (q.get('state') !== state) throw new Error(`${name} 登入失敗，請重新登入`)
  if (!code) {
    const error = q.get('error')
    if (error === 'access_denied' || error === 'ACCESS_DENIED') throw new LoginCancelled()
    throw new Error(`${name} 登入失敗，請重新登入`)
  }
  await verifyWithServer(provider, { code, codeVerifier })
}

/* ---------------- Apple ---------------- */

/** Apple gives the name in parts; Chinese names read family name first, without a space. */
function joinName(given?: string | null, family?: string | null): string {
  const g = given?.trim() ?? ''
  const f = family?.trim() ?? ''
  if (!g || !f) return g || f
  return /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(g + f) ? f + g : `${g} ${f}`
}

async function appleLogin(): Promise<void> {
  const login = await socialLogin()
  let idToken: string | null
  let code: string | undefined
  let name: string
  try {
    await login.initialize({ apple: { clientId: APPLE_BUNDLE_ID } })
    const res = await login.login({ provider: 'apple', options: { scopes: ['name', 'email'] } })
    idToken = res.result.idToken
    // without a token exchange of its own, the plugin hands over Apple's one-time code here
    code = res.result.accessToken?.token
    name = joinName(res.result.profile.givenName, res.result.profile.familyName)
  } catch (e) {
    if (isCancel(e) || /1001/.test((e as Error)?.message ?? '')) throw new LoginCancelled()
    throw new Error('Apple 登入失敗，請稍後再試')
  }
  if (!idToken) throw new Error('Apple 登入失敗，請稍後再試')
  await verifyWithServer('apple', { idToken, name: name || undefined, code })
}

/* ---------------- entry point ---------------- */

/** Sign in from the app. Resolves once the server has started a session; throws LoginCancelled if closed. */
export function nativeLogin(provider: 'google' | 'line' | 'apple'): Promise<void> {
  return provider === 'apple' ? appleLogin() : codeLogin(provider)
}
