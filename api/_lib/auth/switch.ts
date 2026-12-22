/**
 * POST /api/auth/switch  { userId }  — 切換帳號: make another account remembered on this device the active one.
 *                        { userId: null } — step out of the active account without forgetting it, to sign in
 *                                           to one more (新增帳號); the login page can switch back.
 * Only accounts whose session token is already in this device's cookie can be picked.
 */
import { createSession, deviceCookie, json, readDevice } from '../session.js'
import { markAway } from '../push.js'

export async function POST(request: Request): Promise<Response> {
  let body: { userId?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return json({ ok: false, error: '格式錯誤' }, { status: 400 })
  }
  const { active, accounts } = await readDevice(request)
  // The account left behind is off screen now: its chat messages should be pushed right away.
  if (active && active !== body.userId) await markAway(active)
  if (body.userId === null) {
    return json({ ok: true }, { headers: { 'set-cookie': deviceCookie(request, null, accounts) } })
  }
  const target = accounts.find((a) => a.userId === body.userId)
  if (!target) return json({ ok: false, error: '這個帳號已登出，請重新登入' }, { status: 404 })
  // a fresh token, so an account in steady use never runs into the 30-day expiry
  const fresh = { userId: target.userId, token: await createSession(target.userId) }
  const list = accounts.map((a) => (a === target ? fresh : a))
  return json({ ok: true }, { headers: { 'set-cookie': deviceCookie(request, target.userId, list) } })
}
