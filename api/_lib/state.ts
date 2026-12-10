/**
 * Everything the app needs for the signed-in user, in the same shape as the client's `DB` type,
 * so the pages and selectors work unchanged.
 *
 * Privacy, enforced here rather than in the UI:
 * - other users' email and provider id are never sent;
 * - height / weight / gender of users who hid their basic info are blanked;
 * - pending friend requests and messages only for the signed-in user.
 */
import { db } from './db.js'

/** Milliseconds since epoch, as a JS number. */
const MS = (col: string) => `(extract(epoch from ${col}) * 1000)::float8`

export interface State {
  me: string
  users: unknown[]
  courts: unknown[]
  games: unknown[]
  friendships: unknown[]
  messages: unknown[]
  results: unknown[]
}

export async function loadState(me: string): Promise<State | null> {
  const sql = db()
  const [users, courts, games, friendships, messages, results] = await sql.transaction(
    [
      sql.query(
        `select id, handle, display_name as "displayName", provider,
                case when id = $1 then provider_id else '' end as "providerId",
                case when id = $1 then email end as email,
                avatar_url as "avatarUrl", profile_complete as "profileComplete",
                case when id = $1 or show_basic_info then gender else 'other' end as gender,
                case when id = $1 or show_basic_info then height else 0 end as height,
                case when id = $1 or show_basic_info then weight else 0 end as weight,
                positions, intensity, show_basic_info as "showBasicInfo", avatar_hue as "avatarHue",
                ${MS('created_at')} as "createdAt"
         from users`,
        [me],
      ),
      sql.query(`select id, name, address, lat, lng, indoor, hue from courts order by name`),
      sql.query(
        `select g.id, g.title, g.host_id as "hostId", g.court_id as "courtId", g.date,
                g.start_time as "startTime", g.end_time as "endTime", g.intensity, g.capacity, g.fee, g.notes,
                coalesce((select array_agg(p.user_id order by p.joined_at) from game_players p where p.game_id = g.id), '{}') as "playerIds",
                ${MS('g.created_at')} as "createdAt"
         from games g`,
      ),
      sql.query(
        `select pair_key as key, from_id as "from", to_id as "to", status
         from friendships where status = 'accepted' or from_id = $1 or to_id = $1`,
        [me],
      ),
      sql.query(
        `select id, thread_key as "threadKey", from_id as "fromId", kind, text, game_id as "gameId",
                ${MS('created_at')} as at
         from messages where from_id = $1 or to_id = $1 order by created_at`,
        [me],
      ),
      sql.query(`select user_id as "userId", game_id as "gameId", result from results`),
    ],
    { readOnly: true },
  )

  if (!users.some((u) => (u as { id: string }).id === me)) return null // account no longer exists
  for (const m of messages as { gameId: string | null }[]) if (m.gameId === null) delete (m as { gameId?: string }).gameId
  return { me, users, courts, games, friendships, messages, results }
}
