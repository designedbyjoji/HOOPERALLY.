/**
 * GET /api/state — the data the signed-in user needs (see api/_lib/state.ts). 401 when signed out.
 * ?models=1 adds shoeModels (asked for once, on the first load).
 * Sent with an ETag: when nothing changed since the last poll the browser gets an empty 304.
 */
import { deviceCookie, json, readDevice, readSession } from './_lib/session.js'
import { loadState } from './_lib/state.js'
import { markActive } from './_lib/push.js'

async function etagOf(body: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(body))
  return '"' + Buffer.from(hash).toString('base64url') + '"'
}

export async function GET(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me) return json({ error: '尚未登入' }, { status: 401 })
  try {
    const shoeModels = new URL(request.url).searchParams.get('models') === '1'
    // The app polls this only while it is on screen, so it doubles as "is using the app now".
    const [state] = await Promise.all([loadState(me, { shoeModels }), markActive(me)])
    if (!state) {
      // the account is gone (deleted elsewhere): forget it, keep any others on this device
      const { accounts } = await readDevice(request)
      const rest = accounts.filter((a) => a.userId !== me)
      return json({ error: '找不到帳號，請重新登入' }, { status: 401, headers: { 'set-cookie': deviceCookie(request, null, rest) } })
    }
    const body = JSON.stringify(state)
    const etag = await etagOf(body)
    const headers = { 'cache-control': 'private, no-cache', etag, vary: 'cookie' }
    if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers })
    return new Response(body, { headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } })
  } catch (e) {
    console.error(e)
    return json({ error: '讀取資料失敗，請稍後再試' }, { status: 500 })
  }
}
