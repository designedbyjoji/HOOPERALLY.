/**
 * 通知 of a game that changed or is gone: 球局異動 and 球局已取消 (db/schema.sql game_notices). Sent to the app in
 * state.gameNotices; the push goes out separately (notifyPlayers).
 */
import { db, newId } from './db.js'

export type GameNoticeKind = 'changed' | 'cancelled' | 'host_deleted'

/** Keep one 通知 for each of these players. Never throws: a failed 通知 must not fail the action that caused it. */
export async function addGameNotices(userIds: string[], gameId: string, kind: GameNoticeKind, title: string, detail: string): Promise<void> {
  if (!userIds.length) return
  try {
    const sql = db()
    await sql.transaction(
      userIds.map((u) => sql`
        insert into game_notices (id, user_id, game_id, kind, title, detail)
        values (${newId('gn')}, ${u}, ${gameId}, ${kind}, ${title}, ${detail})`),
    )
  } catch (e) {
    console.error('addGameNotices failed', e)
  }
}
