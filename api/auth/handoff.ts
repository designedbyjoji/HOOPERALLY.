/**
 * POST /api/auth/handoff  { op: 'start' | 'complete' | 'claim', id?, payload? }
 *
 * LINE login from the iPhone home-screen app: after the LINE app approves, iOS opens the return
 * URL in Safari. Safari can't finish that login: LIFF's PKCE code verifier is in the app's storage.
 * - start    (home-screen app): a new handoff id, plus a secret kept in this app's own HttpOnly cookie.
 *            The id rides along in LINE's return URL; the secret never leaves the app.
 * - complete (Safari, after the user confirms): store LINE's return query (?code=…&state=…).
 *            Useless on its own: the code can only be redeemed with the app's verifier.
 * - claim    (home-screen app, polling): with the id and its cookie secret, take that query back
 *            and reload with it, so LIFF finishes the login in the app. Single use; 10 minute expiry.
 */
import { db } from '../_lib/db.js'
import { json } from '../_lib/session.js'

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
  let body: { op?: unknown; id?: unknown; payload?: unknown }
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
    // LINE's return query, e.g. ?code=…&state=…&liffClientId=…&liffRedirectUri=…
    const payload = typeof body.payload === 'string' ? body.payload : ''
    // a query string only: it is put back into the app's address bar as is
    if (payload.length > 4096 || !/^\?[^\s#<>"'`\\]*$/.test(payload)) {
      return json({ error: '登入資料格式不正確，請回到 App 重新按一次 LINE 登入' }, { status: 400 })
    }
    const params = new URLSearchParams(payload)
    if (!params.get('code')) {
      // e.g. ?error=access_denied when LINE login was cancelled. Name the fields (not their values) to tell what came back.
      const keys = [...new Set(params.keys())].join(', ') || '無'
      const why = params.get('error') ? `LINE 回傳：${params.get('error')}` : `收到的欄位：${keys}`
      return json({ error: `LINE 沒有完成登入（${why}），請回到 App 重新按一次 LINE 登入` }, { status: 400 })
    }
    const rows = await sql`
      update login_handoffs set payload = ${payload}
      where id = ${id} and payload is null and created_at > now() - make_interval(mins => ${TTL_MIN})
      returning id`
    if (!rows.length) return json({ error: '這個登入連結已過期，請回到 App 重新按一次 LINE 登入' }, { status: 410 })
    return json({ ok: true })
  }

  if (body.op === 'claim') {
    const secret = readCookie(request)
    if (!secret) return json({ error: '登入已過期，請重新按一次 LINE 登入' }, { status: 410 })
    const hash = await sha256(secret)
    const [row] = await sql`
      select payload from login_handoffs
      where id = ${id} and secret_hash = ${hash} and created_at > now() - make_interval(mins => ${TTL_MIN})`
    if (!row) return json({ error: '登入已過期，請重新按一次 LINE 登入' }, { status: 410 })
    if (!row.payload) return json({ pending: true })
    // single use: only the request that deletes the row gets the query
    const taken = await sql`delete from login_handoffs where id = ${id} and secret_hash = ${hash} returning payload`
    if (!taken.length) return json({ error: '登入已過期，請重新按一次 LINE 登入' }, { status: 410 })
    return json({ ok: true, payload: taken[0].payload }, { headers: { 'set-cookie': handoffCookie(request, '', 0) } })
  }

  return json({ error: '格式錯誤' }, { status: 400 })
}
