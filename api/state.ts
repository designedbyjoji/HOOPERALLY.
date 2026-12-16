/** GET /api/state — all data the signed-in user can see (see api/_lib/state.ts). 401 when signed out. */
import { json, readSession, sessionCookie } from './_lib/session.js'
import { loadState } from './_lib/state.js'
import { markActive } from './_lib/push.js'

export async function GET(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me) return json({ error: '尚未登入' }, { status: 401 })
  try {
    // The app polls this only while it is on screen, so it doubles as "is using the app now".
    const [state] = await Promise.all([loadState(me), markActive(me)])
    if (!state) {
      return json({ error: '找不到帳號，請重新登入' }, { status: 401, headers: { 'set-cookie': sessionCookie(request, '', 0) } })
    }
    return json(state)
  } catch (e) {
    console.error(e)
    return json({ error: '讀取資料失敗，請稍後再試' }, { status: 500 })
  }
}
