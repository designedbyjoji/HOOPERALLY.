/**
 * POST /api/auth/handoff  { op: 'start' | 'complete' | 'claim', id? }
 *
 * LINE login from the iPhone home-screen app: after the LINE app approves, iOS opens the return
 * URL in Safari, whose cookies the home-screen app can't see. So:
 * - start    (home-screen app): a new handoff id, plus a secret kept in this app's own HttpOnly cookie.
 *            The id rides along in LINE's return URL; the secret never leaves the app.
 * - complete (Safari, signed in by then, after the user confirms): attach this user to the handoff.
 * - claim    (home-screen app, polling): with the id and its cookie secret, swap a completed
 *            handoff for a session of its own. Single use; everything expires after 10 minutes.
 */
import { db } from '../_lib/db.js'
import { createSession, json, readSession, sessionCookie } from '../_lib/session.js'

const COOKIE = 'hooperally_handoff'
const TTL_MIN = 10

function randomToken(bytes: number): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('')
}

function handoffCookie(request: Request, value: string, maxAge: number): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return `${COOKIE}=${value}; Path=/api/auth/handoff; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}

function readCookie(request: Request): string {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === COOKIE) return v.join('=')
  }
  return ''
}

export async function POST(request: Request): Promise<Response> {
  let body: { op?: unknown; id?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return json({ error: '格式錯誤' }, { status: 400 })
  }
  const id = typeof body.id === 'string' && /^[\w-]{16,64}$/.test(body.id) ? body.id : ''
  const sql = db()

  if (body.op === 'start') {
    const newId = randomToken(18)
    const secret = randomToken(32)
    await sql`delete from login_handoffs where created_at < now() - make_interval(mins => ${TTL_MIN})`
    await sql`insert into login_handoffs (id, secret_hash) values (${newId}, ${await sha256(secret)})`
    return json({ id: newId }, { headers: { 'set-cookie': handoffCookie(request, secret, TTL_MIN * 60) } })
  }

  if (!id) return json({ error: '登入連結無效' }, { status: 400 })

  if (body.op === 'complete') {
    const userId = await readSession(request)
    if (!userId) return json({ error: '請先登入' }, { status: 401 })
    const rows = await sql`
      update login_handoffs set user_id = ${userId}
      where id = ${id} and user_id is null and created_at > now() - make_interval(mins => ${TTL_MIN})
      returning id`
    if (!rows.length) return json({ error: '這個登入連結已過期，請回到 App 重新按一次 LINE 登入' }, { status: 410 })
    return json({ ok: true })
  }

  if (body.op === 'claim') {
    const secret = readCookie(request)
    if (!secret) return json({ error: '登入已過期，請重新按一次 LINE 登入' }, { status: 410 })
    const hash = await sha256(secret)
    const [row] = await sql`
      select user_id from login_handoffs
      where id = ${id} and secret_hash = ${hash} and created_at > now() - make_interval(mins => ${TTL_MIN})`
    if (!row) return json({ error: '登入已過期，請重新按一次 LINE 登入' }, { status: 410 })
    if (!row.user_id) return json({ pending: true })
    // single use: only the request that deletes the row gets the session
    const taken = await sql`delete from login_handoffs where id = ${id} and secret_hash = ${hash} returning user_id`
    if (!taken.length) return json({ error: '登入已過期，請重新按一次 LINE 登入' }, { status: 410 })
    const token = await createSession(taken[0].user_id as string)
    const headers = new Headers()
    headers.append('set-cookie', sessionCookie(request, token))
    headers.append('set-cookie', handoffCookie(request, '', 0))
    return json({ ok: true }, { headers })
  }

  return json({ error: '格式錯誤' }, { status: 400 })
}
