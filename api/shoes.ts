/**
 * GET /api/shoes?user=… — another player's 實戰球鞋櫃, for their Hooper Profile. Signed-in players only,
 * and empty when the player turned off 顯示在個人檔案 for it (users.show_shoes).
 * Fetched when a profile is opened rather than sent in /api/state, which would carry every player's shoes
 * on every poll.
 */
import { db } from './_lib/db.js'
import { json, readSession } from './_lib/session.js'
import { SHOES_OF, tidyShoes } from './_lib/state.js'

export async function GET(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me) return json({ error: '尚未登入' }, { status: 401 })
  const user = new URL(request.url).searchParams.get('user')
  if (!user) return json({ error: '缺少 user' }, { status: 400 })
  try {
    const sql = db()
    const [owner] = await sql`select show_shoes from users where id = ${user}`
    if (!owner || (!owner.show_shoes && user !== me)) return json({ shoes: [] })
    const shoes = await sql.query(SHOES_OF, [user])
    return json({ shoes: tidyShoes(shoes as unknown[]) })
  } catch (e) {
    console.error(e)
    return json({ error: '讀取球鞋櫃失敗' }, { status: 500 })
  }
}
