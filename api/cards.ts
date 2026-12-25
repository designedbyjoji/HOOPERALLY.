/**
 * GET /api/cards?user=… — another player's 球員卡收藏 cards that they show on their HOOPER 檔案
 * (public and not taken down after a report). Signed-in players only. Kept for app versions from before
 * /api/profile, which the app now uses.
 * Fetched when a profile is opened rather than sent in /api/state, which would carry every player's cards on every poll.
 */
import { db } from './_lib/db.js'
import { json, readSession } from './_lib/session.js'
import { cardsOf } from './_lib/state.js'

export async function GET(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me) return json({ error: '尚未登入' }, { status: 401 })
  const user = new URL(request.url).searchParams.get('user')
  if (!user) return json({ error: '缺少 user' }, { status: 400 })
  try {
    const cards = await db().query(cardsOf(true), [user])
    return json({ cards })
  } catch (e) {
    console.error(e)
    return json({ error: '讀取球員卡失敗' }, { status: 500 })
  }
}
