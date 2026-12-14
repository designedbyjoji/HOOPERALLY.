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

/** One player's shoes (實戰球鞋櫃), the 主戰球鞋 first. $1 is the player's id. Photos are served by /api/shoe-photo. */
export const SHOES_OF = `
  select id, brand, model, case when photo is null then null else '/api/shoe-photo?id=' || id || '&v=' || photo_v end as "photoUrl",
         photo is not null and photo_v like 'cut-%' as "photoCut",
         is_default as "isDefault", ${MS('created_at')} as "createdAt"
  from shoes where user_id = $1 order by is_default desc, created_at`

/** Drop empty fields from SHOES_OF rows, to match the client's Shoe type. */
export function tidyShoes(shoes: unknown[]): unknown[] {
  for (const s of shoes as { photoUrl: string | null; photoCut?: boolean }[]) {
    if (s.photoUrl === null) delete (s as { photoUrl?: string }).photoUrl
    if (!s.photoCut) delete s.photoCut
  }
  return shoes
}

export interface State {
  me: string
  users: unknown[]
  courts: unknown[]
  games: unknown[]
  friendships: unknown[]
  messages: unknown[]
  results: unknown[]
  /** Only the signed-in user's own playlists. */
  playlists: unknown[]
  /** Only the signed-in user's own saved courts. */
  favoriteCourts: unknown[]
  /** Only the signed-in user's own shoes (photos are served separately by /api/shoe-photo). */
  shoes: unknown[]
  /** Brand + model pairs players have added, most common first: suggestions when adding shoes. */
  shoeModels: unknown[]
}

export async function loadState(me: string): Promise<State | null> {
  const sql = db()
  const [users, courts, games, friendships, messages, results, playlists, favoriteCourts, shoes, shoeModels] = await sql.transaction(
    [
      sql.query(
        `select id, handle, display_name as "displayName", provider,
                case when id = $1 then provider_id else '' end as "providerId",
                case when id = $1 then email end as email,
                avatar_url as "avatarUrl", profile_complete as "profileComplete",
                case when id = $1 or show_basic_info then gender else 'other' end as gender,
                case when id = $1 or show_basic_info then height else 0 end as height,
                case when id = $1 or show_basic_info then weight else 0 end as weight,
                positions, intensity, show_basic_info as "showBasicInfo", show_shoes as "showShoes", avatar_hue as "avatarHue",
                ${MS('created_at')} as "createdAt"
         from users`,
        [me],
      ),
      sql.query(
        `select c.id, c.name, c.address, c.lat, c.lng, c.indoor, c.hue, c.place_id as "placeId",
                (select count(*)::int from favorite_courts f where f.court_id = c.id) as saves
         from courts c order by c.name`,
      ),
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
      sql.query(
        `select id, service, kind, url, title, cover_url as "coverUrl", is_default as "isDefault",
                ${MS('created_at')} as "createdAt"
         from playlists where user_id = $1 order by is_default desc, created_at`,
        [me],
      ),
      sql.query(
        `select court_id as "courtId", is_default as "isDefault", ${MS('created_at')} as "createdAt"
         from favorite_courts where user_id = $1 order by is_default desc, created_at`,
        [me],
      ),
      sql.query(SHOES_OF, [me]),
      sql.query(
        `select min(brand) as brand, min(model) as model from shoes
         group by lower(brand), lower(model) order by count(*) desc, min(model) limit 400`,
      ),
    ],
    { readOnly: true },
  )

  if (!users.some((u) => (u as { id: string }).id === me)) return null // account no longer exists
  for (const m of messages as { gameId: string | null }[]) if (m.gameId === null) delete (m as { gameId?: string }).gameId
  for (const c of courts as { placeId: string | null }[]) if (c.placeId === null) delete (c as { placeId?: string }).placeId
  for (const p of playlists as { coverUrl: string | null }[]) if (p.coverUrl === null) delete (p as { coverUrl?: string }).coverUrl
  tidyShoes(shoes)
  return { me, users, courts, games, friendships, messages, results, playlists, favoriteCourts, shoes, shoeModels }
}
