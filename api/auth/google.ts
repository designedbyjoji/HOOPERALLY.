/**
 * POST /api/auth/google
 *   { credential: "<Google ID token>" }        website: from Google Identity Services
 *   { code, codeVerifier }                       app: OAuth code + PKCE from the system login sheet,
 *                                                redeemed here with GOOGLE_CLIENT_SECRET
 *
 * Verifies the ID token (signature against Google's public keys, issuer, audience = our client ID,
 * expiry), then starts a session.
 */
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { readCodeExchange, redeemCode } from '../_lib/oauth.js'
import { createSession, json, sessionCookie } from '../_lib/session.js'
import type { VerifiedIdentity } from '../_lib/session.js'
import { upsertUser } from '../_lib/users.js'

const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))

interface GoogleClaims {
  sub: string
  email?: string
  email_verified?: boolean
  name?: string
  picture?: string
}

export async function POST(request: Request): Promise<Response> {
  const clientId = (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim()
  if (!clientId) return json({ error: 'Google 登入尚未設定（缺少 GOOGLE_CLIENT_ID）' }, { status: 500 })

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return json({ error: '格式錯誤' }, { status: 400 })
  }

  let credential = typeof body.credential === 'string' ? body.credential : ''
  const exchange = readCodeExchange(body)
  if (!credential && exchange) {
    const secret = (process.env.GOOGLE_CLIENT_SECRET || '').trim()
    if (!secret) return json({ error: 'Google 登入尚未設定（缺少 GOOGLE_CLIENT_SECRET）' }, { status: 500 })
    try {
      credential = (await redeemCode('https://oauth2.googleapis.com/token', request, exchange, clientId, secret)) ?? ''
    } catch {
      return json({ error: '無法連線到 Google，請稍後再試' }, { status: 502 })
    }
    if (!credential) return json({ error: 'Google 驗證失敗，請重新登入' }, { status: 401 })
  }
  if (!credential) return json({ error: '缺少 credential' }, { status: 400 })

  let claims: GoogleClaims
  try {
    const { payload } = await jwtVerify(credential, GOOGLE_JWKS, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: clientId,
      clockTolerance: 60,
    })
    claims = payload as unknown as GoogleClaims
  } catch {
    return json({ error: 'Google 驗證失敗，請重新登入' }, { status: 401 })
  }

  const user: VerifiedIdentity = {
    provider: 'google',
    subject: claims.sub,
    name: claims.name || claims.email?.split('@')[0] || 'Google 使用者',
    // Only trust the address if Google says it is verified.
    email: claims.email_verified ? claims.email : undefined,
    picture: claims.picture,
  }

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
