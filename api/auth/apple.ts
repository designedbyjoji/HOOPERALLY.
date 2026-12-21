/**
 * POST /api/auth/apple  { idToken: "<Apple identity token>", name?: string }
 *
 * Sign in with Apple from the iOS app. Verifies the identity token (signature against Apple's
 * public keys, issuer, audience = the app's bundle ID, expiry), then starts a session.
 * Apple only shares the person's name on their very first sign-in, and only to the app, so the
 * app sends it along; it is used just to name a new account.
 */
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { createSession, json, sessionCookie } from '../_lib/session.js'
import type { VerifiedIdentity } from '../_lib/session.js'
import { upsertUser } from '../_lib/users.js'

const APPLE_JWKS = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'))

interface AppleClaims {
  sub: string
  email?: string
  /** Apple sends a boolean or the string "true". */
  email_verified?: boolean | string
}

export async function POST(request: Request): Promise<Response> {
  const bundleId = (process.env.APPLE_BUNDLE_ID || 'com.hooperally.app').trim()

  let body: { idToken?: unknown; name?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return json({ error: '格式錯誤' }, { status: 400 })
  }
  if (typeof body.idToken !== 'string' || !body.idToken) return json({ error: '缺少 Apple token' }, { status: 400 })

  let claims: AppleClaims
  try {
    const { payload } = await jwtVerify(body.idToken, APPLE_JWKS, {
      issuer: 'https://appleid.apple.com',
      audience: bundleId,
      clockTolerance: 60,
    })
    claims = payload as unknown as AppleClaims
  } catch {
    return json({ error: 'Apple 驗證失敗，請重新登入' }, { status: 401 })
  }

  const verified = claims.email_verified === true || claims.email_verified === 'true'
  const email = verified ? claims.email : undefined
  // Hide My Email addresses (…@privaterelay.appleid.com) make a meaningless name.
  const fromEmail = email && !email.endsWith('@privaterelay.appleid.com') ? email.split('@')[0] : ''
  const name = (typeof body.name === 'string' ? body.name.trim() : '') || fromEmail || 'Apple 使用者'

  const user: VerifiedIdentity = { provider: 'apple', subject: claims.sub, name, email }

  let userId: string
  try {
    userId = await upsertUser(user)
  } catch (e) {
    console.error(e)
    return json({ error: '登入時資料庫發生錯誤，請稍後再試' }, { status: 500 })
  }
  const token = await createSession(userId)
  return json({ ok: true }, { headers: { 'set-cookie': sessionCookie(request, token) } })
}
