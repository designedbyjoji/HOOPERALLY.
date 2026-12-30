/**
 * Sign in with Apple's tokens, for 刪除帳號: Apple asks that deleting an account also takes back the app's
 * access to their Apple ID (its entry under 設定 → Apple ID → 使用 Apple 登入).
 * At sign-in the app sends Apple's one-time code, traded here for a refresh token (users.apple_refresh_token);
 * deleting the account revokes it.
 *
 * Needs a key from Apple Developer > Keys with "Sign in with Apple" enabled for com.hooperally.app:
 *   APPLE_KEY / APPLE_KEY_ID   left out, the push key is used (APNS_KEY / APNS_KEY_ID: one key can have both services)
 * Nothing here throws: without the key, or if Apple can't be reached, signing in and deleting still work.
 */
import { decodeJwt, importPKCS8, SignJWT } from 'jose'

const APPLE = 'https://appleid.apple.com'
export const appleClientId = () => (process.env.APPLE_BUNDLE_ID || 'com.hooperally.app').trim()

async function post(path: string, fields: Record<string, string>): Promise<Response | null> {
  const own = !!(process.env.APPLE_KEY && process.env.APPLE_KEY_ID)
  const pem = (own ? process.env.APPLE_KEY : process.env.APNS_KEY)?.replace(/\\n/g, '\n').trim()
  const kid = own ? process.env.APPLE_KEY_ID : process.env.APNS_KEY_ID
  if (!pem || !kid) return null
  const clientId = appleClientId()
  const secret = await new SignJWT()
    .setProtectedHeader({ alg: 'ES256', kid })
    .setIssuer(process.env.APNS_TEAM_ID || '357M7R5652')
    .setSubject(clientId)
    .setAudience(APPLE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(await importPKCS8(pem, 'ES256'))
  const res = await fetch(APPLE + path, {
    method: 'POST',
    body: new URLSearchParams({ client_id: clientId, client_secret: secret, ...fields }),
    signal: AbortSignal.timeout(6000),
  })
  // invalid_client: the key hasn't got Sign in with Apple enabled
  if (!res.ok) console.error(`apple ${path} failed`, res.status, (await res.text()).slice(0, 200))
  return res.ok ? res : null
}

/** The refresh token for a sign-in's code, or null. `sub`: whose sign-in it must be. */
export async function appleRefreshToken(code: string, sub: string): Promise<string | null> {
  try {
    const res = await post('/auth/token', { grant_type: 'authorization_code', code })
    if (!res) return null
    const t = (await res.json()) as { refresh_token?: string; id_token?: string }
    return t.refresh_token && t.id_token && decodeJwt(t.id_token).sub === sub ? t.refresh_token : null
  } catch (e) {
    console.error('apple token exchange failed', e)
    return null
  }
}

export async function revokeAppleToken(token: string): Promise<void> {
  try {
    await post('/auth/revoke', { token, token_type_hint: 'refresh_token' })
  } catch (e) {
    console.error('apple token revoke failed', e)
  }
}
