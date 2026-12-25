/**
 * GET /api/shoes?user=… — another player's 實戰球鞋櫃 pairs that they show on their HOOPER 檔案.
 * Signed-in players only. Kept for app versions from before /api/profile, which the app now uses.
 */
import { db } from './_lib/db.js'
import { json, readSession } from './_lib/session.js'
import { shoesOf, tidyShoes } from './_lib/state.js'

export async function GET(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me) return json({ error: '尚未登入' }, { status: 401 })
  const user = new URL(request.url).searchParams.get('user')
  if (!user) return json({ error: '缺少 user' }, { status: 400 })
  try {
    const shoes = await db().query(shoesOf(user !== me), [user])
    return json({ shoes: tidyShoes(shoes as unknown[]) })
  } catch (e) {
    console.error(e)
    return json({ error: '讀取球鞋櫃失敗' }, { status: 500 })
  }
}
