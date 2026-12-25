/**
 * GET /api/profile?user=… — what another player shows on their HOOPER 檔案's three tabs: the 球員卡,
 * 球鞋 and 歌單 they made public (cards taken down after a report never). Signed-in players only.
 * Fetched when a profile is opened rather than sent in /api/state, which would carry every player's
 * shelves on every poll.
 */
import { db } from './_lib/db.js'
import { json, readSession } from './_lib/session.js'
import { cardsOf, playlistsOf, shoesOf, tidyPlaylists, tidyShoes } from './_lib/state.js'

export async function GET(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me) return json({ error: '尚未登入' }, { status: 401 })
  const user = new URL(request.url).searchParams.get('user')
  if (!user) return json({ error: '缺少 user' }, { status: 400 })
  try {
    const sql = db()
    // blocked either way: nothing to show
    const [{ blocked }] = (await sql`
      select exists(select 1 from blocks where (blocker_id = ${me} and blocked_id = ${user}) or (blocker_id = ${user} and blocked_id = ${me})) as blocked`) as { blocked: boolean }[]
    if (blocked) return json({ cards: [], shoes: [], playlists: [] })
    const [cards, shoes, playlists] = await Promise.all([
      sql.query(cardsOf(true), [user]),
      sql.query(shoesOf(true), [user]),
      sql.query(playlistsOf(true), [user]),
    ])
    return json({ cards, shoes: tidyShoes(shoes as unknown[]), playlists: tidyPlaylists(playlists as unknown[]) })
  } catch (e) {
    console.error(e)
    return json({ error: '讀取個人檔案失敗' }, { status: 500 })
  }
}
