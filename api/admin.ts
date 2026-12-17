/**
 * GET /api/admin — site numbers for the owner only (src/pages/Admin.tsx).
 * Anyone else gets 404, as if the endpoint did not exist.
 * Admins: ADMIN_USER_IDS (comma-separated user ids) if set, else the owner's account.
 */
import { db } from './_lib/db.js'
import { json, readSession } from './_lib/session.js'

const DEFAULT_ADMINS = ['u-8a74f6d60b75', 'u-71af8fc6e03d']

function admins(): string[] {
  const env = process.env.ADMIN_USER_IDS?.split(',').map((s) => s.trim()).filter(Boolean)
  return env?.length ? env : DEFAULT_ADMINS
}

export async function GET(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me || !admins().includes(me)) return json({ error: 'Not found' }, { status: 404 })
  try {
    const sql = db()
    // Days and "today" are counted in Taiwan time.
    const [totals, daily, users] = await sql.transaction([
      sql`select
            (select count(*)::int from users) as users,
            (select count(*)::int from users where provider = 'google') as google,
            (select count(*)::int from users where provider = 'line') as line,
            (select count(*)::int from users where profile_complete) as complete,
            (select count(*)::int from users where (created_at at time zone 'Asia/Taipei')::date = (now() at time zone 'Asia/Taipei')::date) as today,
            (select count(*)::int from users where created_at > now() - interval '7 days') as week,
            (select count(*)::int from games) as games,
            (select count(*)::int from game_players) as joins,
            (select count(*)::int from messages) as messages,
            (select count(*)::int from friendships where status = 'accepted') as friendships,
            (select count(*)::int from push_subscriptions) as push`,
      sql`select to_char((created_at at time zone 'Asia/Taipei')::date, 'YYYY-MM-DD') as day, count(*)::int as n
          from users
          where created_at > now() - interval '30 days'
          group by 1 order by 1`,
      sql`select u.id, u.display_name as name, u.handle, u.provider, u.avatar_url as avatar,
                 u.profile_complete as complete, u.created_at as "createdAt",
                 (select count(*)::int from games g where g.host_id = u.id) as hosted,
                 (select count(*)::int from game_players p where p.user_id = u.id) as joined
          from users u
          order by u.created_at desc`,
    ])
    return json({ totals: totals[0], daily, users })
  } catch (e) {
    console.error(e)
    return json({ error: '讀取統計失敗' }, { status: 500 })
  }
}
