/**
 * POST /api/auth/line
 *   { idToken?: string, accessToken?: string }   website: tokens from LIFF
 *   { code, codeVerifier }                       app: OAuth code + PKCE from the system login sheet,
 *                                                redeemed here with LINE_CHANNEL_SECRET
 *
 * Verifies a LINE login with LINE's own API, then starts a session.
 * - ID token (preferred, carries email if granted): POST /oauth2/v2.1/verify checks signature,
 *   issuer, audience (= our channel ID) and expiry. It expires after about an hour, though.
 * - Access token (fallback, valid ~30 days): check it was issued to our channel, then read /v2/profile.
 */
import { readCodeExchange, redeemCode } from '../_lib/oauth.js'
import { createSession, json, sessionCookie } from '../_lib/session.js'
import type { VerifiedIdentity } from '../_lib/session.js'
import { upsertUser } from '../_lib/users.js'

const LINE_API = 'https://api.line.me'

/** LINE Login channel ID. A LIFF ID is "<channelId>-<suffix>", so it can be derived from that. */
function channelId(): string {
  return (process.env.LINE_CHANNEL_ID || (process.env.VITE_LIFF_ID || '').split('-')[0]).trim()
}

async function fromIdToken(idToken: string, clientId: string): Promise<VerifiedIdentity | null> {
  const res = await fetch(`${LINE_API}/oauth2/v2.1/verify`, {
    method: 'POST',
    body: new URLSearchParams({ id_token: idToken, client_id: clientId }),
  })
  if (!res.ok) return null
  const c = (await res.json()) as { sub?: string; aud?: string; name?: string; picture?: string; email?: string }
  if (!c.sub || c.aud !== clientId) return null
  return { provider: 'line', subject: c.sub, name: c.name || 'LINE 使用者', picture: c.picture, email: c.email }
}

async function fromAccessToken(accessToken: string, clientId: string): Promise<VerifiedIdentity | null> {
  const v = await fetch(`${LINE_API}/oauth2/v2.1/verify?access_token=${encodeURIComponent(accessToken)}`)
  if (!v.ok) return null
  const info = (await v.json()) as { client_id?: string; expires_in?: number }
  // Reject tokens issued to some other channel.
  if (info.client_id !== clientId || !(Number(info.expires_in) > 0)) return null

  const p = await fetch(`${LINE_API}/v2/profile`, { headers: { authorization: `Bearer ${accessToken}` } })
  if (!p.ok) return null
  const profile = (await p.json()) as { userId?: string; displayName?: string; pictureUrl?: string }
  if (!profile.userId) return null
  return { provider: 'line', subject: profile.userId, name: profile.displayName || 'LINE 使用者', picture: profile.pictureUrl }
}

export async function POST(request: Request): Promise<Response> {
  const clientId = channelId()
  if (!/^\d+$/.test(clientId)) return json({ error: 'LINE 登入尚未設定（缺少 LINE_CHANNEL_ID / VITE_LIFF_ID）' }, { status: 500 })

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return json({ error: '格式錯誤' }, { status: 400 })
  }
  let idToken = typeof body.idToken === 'string' ? body.idToken : ''
  const accessToken = typeof body.accessToken === 'string' ? body.accessToken : ''
  const exchange = readCodeExchange(body)
  if (!idToken && !accessToken && !exchange) return json({ error: '缺少 LINE token' }, { status: 400 })

  let user: VerifiedIdentity | null = null
  try {
    if (!idToken && !accessToken && exchange) {
      const secret = (process.env.LINE_CHANNEL_SECRET || '').trim()
      if (!secret) return json({ error: 'LINE 登入尚未設定（缺少 LINE_CHANNEL_SECRET）' }, { status: 500 })
      idToken = (await redeemCode(`${LINE_API}/oauth2/v2.1/token`, request, exchange, clientId, secret)) ?? ''
    }
    if (idToken) user = await fromIdToken(idToken, clientId)
    if (!user && accessToken) user = await fromAccessToken(accessToken, clientId)
  } catch {
    return json({ error: '無法連線到 LINE，請稍後再試' }, { status: 502 })
  }
  if (!user) return json({ error: 'LINE 驗證失敗，請重新登入' }, { status: 401 })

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
