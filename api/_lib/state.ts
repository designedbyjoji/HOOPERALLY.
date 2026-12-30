/**
 * What the app needs for the signed-in user, in the same shape as the client's `DB` type,
 * so the pages and selectors work unchanged.
 *
 * Polled every few seconds by every open app, so it only carries what concerns the signed-in user,
 * never the whole database: it must stay the same size as the site grows.
 * - games: upcoming ones (for 球局地圖), plus the user's own and those shared in their chats;
 * - users: the user, their friends / requests / chat partners, and the hosts and players of those games.
 *   Anyone else is fetched when needed by /api/users (search, a profile opened from a link);
 * - friendships, messages, results: only the user's own. Other players' counts come in users[].stats;
 * - profile photos are URLs (Blob storage, or LINE / Google), never the photo itself;
 * - shoeModels (suggestions for adding shoes) only when asked for, not on every poll.
 *
 * Privacy, enforced here rather than in the UI:
 * - other users' email and provider id are never sent;
 * - height / weight / gender of users who hid their basic info are blanked (height / weight 0 also when not filled in);
 * - pending friend requests and messages only for the signed-in user.
 */
import { db } from './db.js'

/** Milliseconds since epoch, as a JS number. */
const MS = (col: string) => `(extract(epoch from ${col}) * 1000)::float8`

/**
 * One player's shoes (實戰球鞋櫃), the 主戰球鞋 first. $1 is the player's id. With `publicOnly`, only the
 * pairs shown on their HOOPER 檔案, for other players. photo is the photo's URL in Blob storage (see photos.ts).
 */
export const shoesOf = (publicOnly: boolean) => `
  select id, brand, model, photo as "photoUrl",
         photo is not null and photo_v like 'cut-%' as "photoCut",
         is_default as "isDefault", is_public as "isPublic", ${MS('created_at')} as "createdAt"
  from shoes where user_id = $1 ${publicOnly ? 'and is_public' : ''} order by is_default desc, created_at`

/** One player's 球局歌單, the default first. $1 is the player's id. With `publicOnly`, only those shown on their HOOPER 檔案. */
export const playlistsOf = (publicOnly: boolean) => `
  select id, service, kind, url, title, cover_url as "coverUrl", is_default as "isDefault", is_public as "isPublic",
         ${MS('created_at')} as "createdAt"
  from playlists where user_id = $1 ${publicOnly ? 'and is_public' : ''} order by is_default desc, created_at`

/** Drop empty fields from playlistsOf rows, to match the client's Playlist type. */
export function tidyPlaylists(playlists: unknown[]): unknown[] {
  for (const p of playlists as { coverUrl: string | null }[]) if (p.coverUrl === null) delete (p as { coverUrl?: string }).coverUrl
  return playlists
}

/**
 * One player's 球員卡收藏, newest first. $1 is the player's id. With `publicOnly`, only the cards shown
 * on their HOOPER 檔案 (public, not taken down), for other players.
 */
export const cardsOf = (publicOnly: boolean) => `
  select id, name, team, number, front, back, is_public as "isPublic", hidden, ${MS('created_at')} as "createdAt"
  from player_cards where user_id = $1 ${publicOnly ? 'and is_public and not hidden' : ''}
  order by created_at desc`

/** Drop empty fields from shoesOf rows, to match the client's Shoe type. */
export function tidyShoes(shoes: unknown[]): unknown[] {
  for (const s of shoes as { photoUrl: string | null; photoCut?: boolean }[]) {
    if (s.photoUrl === null) delete (s as { photoUrl?: string }).photoUrl
    if (!s.photoCut) delete s.photoCut
  }
  return shoes
}

/**
 * Columns of a user as the client's User type, for the table aliased `u`. $1 is the signed-in user's id.
 * avatar_url is a photo the player uploaded (its URL in Blob storage, see photos.ts) or LINE / Google's.
 * stats: what a profile shows (friends, games, wins, losses), counted here so other players' friendships
 * and results need not be sent.
 */
export const USER_COLS = `
  u.id, u.handle, u.display_name as "displayName", u.provider,
  case when u.id = $1 then u.provider_id else '' end as "providerId",
  case when u.id = $1 then u.email end as email,
  u.avatar_url as "avatarUrl",
  u.profile_complete as "profileComplete",
  case when u.id = $1 or u.show_basic_info then u.gender else 'other' end as gender,
  case when u.id = $1 or u.show_basic_info then coalesce(u.height, 0) else 0 end as height,
  case when u.id = $1 or u.show_basic_info then coalesce(u.weight, 0) else 0 end as weight,
  u.positions, u.intensity, u.show_basic_info as "showBasicInfo", u.avatar_hue as "avatarHue",
  (u.id = $1 and u.suspended_at is not null) as suspended,
  ${MS('u.created_at')} as "createdAt",
  json_build_object(
    'friends', (select count(*)::int from friendships f where f.status = 'accepted' and (f.from_id = u.id or f.to_id = u.id)),
    'games', (select count(*)::int from game_players p where p.user_id = u.id),
    'wins', (select count(*)::int from results r where r.user_id = u.id and r.result = 'win'),
    'losses', (select count(*)::int from results r where r.user_id = u.id and r.result = 'loss'),
    -- 球局評分 of the games they hosted, by their players (not their own): the average, and how many
    'rating', (select round(avg(gr.score), 1)::float8 from game_ratings gr where gr.host_id = u.id and gr.user_id <> u.id and gr.score is not null),
    'ratings', (select count(*)::int from game_ratings gr where gr.host_id = u.id and gr.user_id <> u.id and gr.score is not null)
  ) as stats`

/** Drop empty fields from USER_COLS rows, to match the client's User type. */
export function tidyUsers(users: unknown[]): unknown[] {
  for (const u of users as { avatarUrl: string | null; email?: string | null; suspended?: boolean }[]) {
    if (u.avatarUrl === null) delete (u as { avatarUrl?: string }).avatarUrl
    if (!u.suspended) delete u.suspended // only ever true for the signed-in player (停權)
    if (u.email === null) delete u.email
  }
  return users
}

/** Ids of the players the signed-in user ($1) blocked, or who blocked them: hidden both ways. */
export const BLOCKED = `
  select blocked_id from blocks where blocker_id = $1
  union select blocker_id from blocks where blocked_id = $1`

/**
 * Ids of the games sent to the signed-in user ($1): upcoming ones (from $2, yesterday's date in Taipei,
 * so a game running past midnight stays), the user's own, and those shared in their chats.
 * A 私人球局 is upcoming for the host's friends only; anyone else gets it only once they joined or it
 * was shared with them in a chat.
 */
const GAME_IDS = `
  select id from games where date >= $2 and host_id not in (${BLOCKED})
    and host_id not in (select id from users where suspended_at is not null)
    and (not is_private or host_id in (
      select case when from_id = $1 then to_id else from_id end from friendships
      where status = 'accepted' and (from_id = $1 or to_id = $1)))
  union select id from games where host_id = $1
  union select game_id from game_players where user_id = $1
  union select game_id from messages where (from_id = $1 or to_id = $1) and game_id is not null`

/** Ids of the users sent to the signed-in user ($1). */
const USER_IDS = `
  select $1::text as id
  union select case when from_id = $1 then to_id else from_id end from friendships where from_id = $1 or to_id = $1
  union select case when from_id = $1 then to_id else from_id end from messages where from_id = $1 or to_id = $1
  union select host_id from games where id in (${GAME_IDS})
  union select user_id from game_players where game_id in (${GAME_IDS})`

/** Yesterday's date in Taipei (UTC+8), as games.date spells it. */
function sinceDate(): string {
  return new Date(Date.now() + 8 * 3_600_000 - 86_400_000).toISOString().slice(0, 10)
}

export interface State {
  me: string
  users: unknown[]
  courts: unknown[]
  games: unknown[]
  friendships: unknown[]
  messages: unknown[]
  /** Only the signed-in user's own results. */
  results: unknown[]
  /** Only the signed-in user's own playlists. */
  playlists: unknown[]
  /** Only the signed-in user's own saved courts. */
  favoriteCourts: unknown[]
  /** Only the signed-in user's own shoes (photos are Blob storage URLs). */
  shoes: unknown[]
  /** Brand + model pairs players have added, most common first: suggestions when adding shoes. Only when asked for. */
  shoeModels?: unknown[]
  /** Only the signed-in user's own 球員卡收藏 (pictures are Blob storage URLs). */
  cards: unknown[]
  /** 賽事刊登 approved for Home's「打個比賽？」and not yet over: only what the card shows, never who sent it or how to reach them. */
  events: unknown[]
  /** The signed-in user's own 賽事刊登, any status, newest first. */
  myEvents: unknown[]
  /** Players the signed-in user blocked (not those who blocked them), latest first. */
  blocked: unknown[]
  /** 聊天室設定 the signed-in user changed: 置頂 and 靜音, per other player. */
  threadSettings: unknown[]
  /** 球局評分: the games the signed-in user rated or closed without rating (the last 30 days), not to be asked again. */
  ratedGames: string[]
  /** 評價我們: whether to ask the signed-in user now (after their 3rd 球局評分; then every 90 days until they say they like it). */
  appReviewDue: boolean
  /** 通知 of games that changed or were cancelled (the last 30 days), newest first. */
  gameNotices: unknown[]
}

export async function loadState(me: string, opts: { shoeModels?: boolean } = {}): Promise<State | null> {
  const sql = db()
  const since = sinceDate()
  const queries = [
    sql.query(`select ${USER_COLS} from users u where u.id in (${USER_IDS})`, [me, since]),
    sql.query(
      `select c.id, c.name, c.address, c.lat, c.lng, c.indoor, c.hue, c.place_id as "placeId",
              (select count(*)::int from favorite_courts f where f.court_id = c.id) as saves
       from courts c order by c.name`,
    ),
    sql.query(
      `select g.id, g.title, g.host_id as "hostId", g.court_id as "courtId", g.date,
              g.start_time as "startTime", g.end_time as "endTime", g.intensity, g.capacity, g.fee, g.notes,
              g.is_private as "isPrivate",
              coalesce((select array_agg(p.user_id order by p.joined_at) from game_players p where p.game_id = g.id), '{}') as "playerIds",
              coalesce((select array_agg(${MS('p.joined_at')} order by p.joined_at) from game_players p where p.game_id = g.id), '{}') as "joinedAt",
              ${MS('g.created_at')} as "createdAt"
       from games g where g.id in (${GAME_IDS})`,
      [me, since],
    ),
    sql.query(
      `select pair_key as key, from_id as "from", to_id as "to", status, ${MS('created_at')} as at, ${MS('accepted_at')} as "acceptedAt"
       from friendships where from_id = $1 or to_id = $1`,
      [me],
    ),
    sql.query(
      // a shared card comes with its pictures (URLs), unless it was deleted or taken down since
      // 回覆: what the answered message said, kept with the reply (still shown after 為自己刪除 the original)
      `select m.id, m.thread_key as "threadKey", m.from_id as "fromId", m.kind, m.text, m.game_id as "gameId",
              case when c.id is not null and not c.hidden then
                json_build_object('id', c.id, 'name', c.name, 'team', c.team, 'number', c.number, 'front', c.front, 'back', c.back)
              end as card,
              case when r.id is not null then
                json_build_object('id', r.id, 'fromId', r.from_id, 'kind', r.kind, 'text', r.text, 'gameId', r.game_id, 'cardName', rc.name)
              end as "replyTo",
              ${MS('m.created_at')} as at
       from messages m left join player_cards c on c.id = m.card_id
       left join messages r on r.id = m.reply_to_id left join player_cards rc on rc.id = r.card_id
       where (m.from_id = $1 or m.to_id = $1)
         and (case when m.from_id = $1 then m.to_id else m.from_id end) not in (${BLOCKED})
         and not exists (select 1 from message_hidden h where h.user_id = $1 and h.message_id = m.id)
       order by m.created_at`,
      [me],
    ),
    sql.query(`select user_id as "userId", game_id as "gameId", result from results where user_id = $1`, [me]),
    sql.query(playlistsOf(false), [me]),
    sql.query(
      `select court_id as "courtId", is_default as "isDefault", ${MS('created_at')} as "createdAt"
       from favorite_courts where user_id = $1 order by is_default desc, created_at`,
      [me],
    ),
    sql.query(shoesOf(false), [me]),
    sql.query(cardsOf(false), [me]),
    // over once the day after ends_on starts in Taiwan; the longest-approved first
    sql.query(
      `select id, title, subtitle, tagline1, tagline2, image, url
       from event_listings
       where status = 'approved' and (ends_on is null or ends_on >= (now() at time zone 'Asia/Taipei')::date)
       order by reviewed_at, created_at limit 20`,
    ),
    sql.query(
      `select id, title, subtitle, tagline1, tagline2, image, url, organizer, contact,
              to_char(starts_on, 'YYYY-MM-DD') as "startsOn", to_char(ends_on, 'YYYY-MM-DD') as "endsOn",
              note, status, admin_note as "adminNote", ${MS('created_at')} as "createdAt",
              ${MS('reviewed_at')} as "reviewedAt"
       from event_listings where user_id = $1 order by created_at desc`,
      [me],
    ),
    sql.query(
      `select u.id, u.handle, u.display_name as "displayName", u.avatar_url as "avatarUrl", u.avatar_hue as "avatarHue",
              ${MS('b.created_at')} as at
       from blocks b join users u on u.id = b.blocked_id
       where b.blocker_id = $1 order by b.created_at desc`,
      [me],
    ),
    sql.query(
      `select other_id as "otherId", ${MS('pinned_at')} as "pinnedAt", muted
       from thread_settings where user_id = $1 and (pinned_at is not null or muted)`,
      [me],
    ),
    sql.query(
      `select game_id as id from game_ratings where user_id = $1 and created_at > now() - interval '30 days'`,
      [me],
    ),
    sql.query(
      `select (select count(*) from game_ratings where user_id = $1 and score is not null) >= 3
              and (app_review_at is null or (app_review_answer is distinct from 'up' and app_review_at < now() - interval '90 days')) as due
       from users where id = $1`,
      [me],
    ),
    sql.query(
      `select id, game_id as "gameId", kind, title, detail, ${MS('created_at')} as at
       from game_notices where user_id = $1 and created_at > now() - interval '30 days'
       order by created_at desc limit 60`,
      [me],
    ),
  ]
  if (opts.shoeModels) {
    queries.push(
      sql.query(
        `select min(brand) as brand, min(model) as model from shoes
         group by lower(brand), lower(model) order by count(*) desc, min(model) limit 400`,
      ),
    )
  }
  const [users, courts, games, friendships, messages, results, playlists, favoriteCourts, shoes, cards, events, myEvents, blocked, threadSettings, rated, review, gameNotices, shoeModels] =
    await sql.transaction(queries, { readOnly: true })

  if (!users.some((u) => (u as { id: string }).id === me)) return null // account no longer exists
  tidyUsers(users)
  for (const t of threadSettings as { pinnedAt: number | null }[]) if (t.pinnedAt === null) delete (t as { pinnedAt?: number }).pinnedAt
  for (const m of messages as { gameId: string | null; card: unknown; replyTo: Record<string, unknown> | null }[]) {
    if (m.gameId === null) delete (m as { gameId?: string }).gameId
    if (m.card === null) delete (m as { card?: unknown }).card
    if (m.replyTo === null) delete (m as { replyTo?: unknown }).replyTo
    else {
      if (m.replyTo.gameId === null) delete m.replyTo.gameId
      if (m.replyTo.cardName === null) delete m.replyTo.cardName
    }
  }
  for (const c of courts as { placeId: string | null }[]) if (c.placeId === null) delete (c as { placeId?: string }).placeId
  tidyPlaylists(playlists)
  tidyShoes(shoes)
  for (const b of blocked as { avatarUrl: string | null }[]) if (b.avatarUrl === null) delete (b as { avatarUrl?: string }).avatarUrl
  const ratedGames = (rated as { id: string }[]).map((r) => r.id)
  const appReviewDue = !!(review as { due: boolean }[])[0]?.due
  return {
    me, users, courts, games, friendships, messages, results, playlists, favoriteCourts, shoes, cards, events, myEvents, blocked, threadSettings,
    ratedGames, appReviewDue, gameNotices, ...(shoeModels ? { shoeModels } : {}),
  }
}
