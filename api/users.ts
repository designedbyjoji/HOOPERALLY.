/**
 * GET /api/users — players outside what /api/state sends (see api/_lib/state.ts), for signed-in players.
 *   ?q=…   search by name or handle: up to 40 players who finished their profile (not the signed-in one);
 *   ?id=…  one player, e.g. a profile opened from a link.
 * Same columns and privacy rules as /api/state.
 */
import { db } from './_lib/db.js'
import { json, readSession } from './_lib/session.js'
import { BLOCKED, USER_COLS, tidyUsers } from './_lib/state.js'

const SEARCH_LIMIT = 40

export async function GET(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me) return json({ error: '尚未登入' }, { status: 401 })
  const params = new URL(request.url).searchParams
  const q = params.get('q')?.trim().toLowerCase().slice(0, 40)
  const id = params.get('id')
  try {
    let rows: unknown[]
    if (id) {
      if (id.length > 100) return json({ error: 'id 不正確' }, { status: 400 })
      // someone who blocked you is not found; someone you blocked still is (to unblock them from their profile)
      rows = (await db().query(
        `select ${USER_COLS} from users u
         where u.id = $2 and not exists(select 1 from blocks where blocker_id = $2 and blocked_id = $1)`,
        [me, id],
      )) as unknown[]
    } else if (q) {
      // escape LIKE wildcards so "_" and "%" match themselves
      const pattern = '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%'
      rows = (await db().query(
        `select ${USER_COLS} from users u
         where u.id <> $1 and u.profile_complete and u.id not in (${BLOCKED}) and u.suspended_at is null
           and (lower(u.display_name) like $2 or lower(u.handle) like $2)
         order by (lower(u.handle) = $3 or lower(u.display_name) = $3) desc, u.display_name
         limit ${SEARCH_LIMIT}`,
        [me, pattern, q],
      )) as unknown[]
    } else {
      return json({ error: '缺少 q 或 id' }, { status: 400 })
    }
    return json({ users: tidyUsers(rows) })
  } catch (e) {
    console.error(e)
    return json({ error: '讀取球友失敗' }, { status: 500 })
  }
}
