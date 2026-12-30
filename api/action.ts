/**
 * POST /api/action  { type: "...", ...args }
 *
 * Every write the app makes goes through here (one function keeps us well under Vercel's
 * function limit). Each action checks its input and permissions, writes, and the response
 * carries the fresh state so the client needs no second request:
 *   200 { ok: true, value?, state }   ·   4xx { ok: false, error }
 */
import { db, isUniqueViolation, newId, threadKeyOf } from './_lib/db.js'
import { json, readDevice, readSession } from './_lib/session.js'
import { loadState } from './_lib/state.js'
import { MusicLinkError, resolveMusicLink } from './_lib/music.js'
import { markAway, notifyPlayers, pushIfAway, pushTo } from './_lib/push.js'
import { addGameNotices } from './_lib/gameNotices.js'
import { countdownOf, endCountdowns, gameTimes, scheduleTicks, tokensOf, updateCountdowns } from './_lib/liveActivity.js'
import { fromQStash, scheduleCallbacks } from './_lib/qstash.js'
import { admins } from './_lib/admins.js'
import { removePhoto, storePhoto } from './_lib/photos.js'
import { hasBadWords } from './_lib/wordFilter.js'

class Fail extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

/* ---------------- input checks ---------------- */

type Args = Record<string, unknown>

const POSITIONS = ['G', 'F', 'C']
const INTENSITIES = ['high', 'mid', 'low']
const GENDERS = ['male', 'female', 'other']

function str(a: Args, k: string, { min = 0, max = 200, trim = true } = {}): string {
  const v = a[k]
  if (typeof v !== 'string') throw new Fail(`缺少 ${k}`)
  const s = trim ? v.trim() : v
  if ([...s].length < min || [...s].length > max) throw new Fail(`${k} 長度不符`)
  return s
}

/** str, for what other players will see: refused with 不當字詞 (api/_lib/wordFilter.ts). */
function publicStr(a: Args, k: string, options?: Parameters<typeof str>[2]): string {
  const s = str(a, k, options)
  if (hasBadWords(s)) throw new Fail('內容含有不當字詞，請修改後再試')
  return s
}

/** A yes/no the app may leave out (older app versions): false when missing. */
function optBool(a: Args, k: string): boolean {
  const v = a[k]
  if (v === undefined) return false
  if (typeof v !== 'boolean') throw new Fail(`${k} 不正確`)
  return v
}

function int(a: Args, k: string, min: number, max: number, message: string): number {
  const v = a[k]
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Fail(message)
  return v
}

function num(a: Args, k: string, min: number, max: number): number {
  const v = a[k]
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Fail(`${k} 不正確`)
  return v
}

function oneOf<T extends string>(a: Args, k: string, options: readonly T[]): T {
  const v = a[k]
  if (typeof v !== 'string' || !options.includes(v as T)) throw new Fail(`${k} 不正確`)
  return v as T
}

function positions(a: Args): string[] {
  const v = a.positions
  if (!Array.isArray(v) || v.length === 0 || v.some((p) => !POSITIONS.includes(p as string))) {
    throw new Fail('請至少選擇一個位置')
  }
  return [...new Set(v as string[])]
}

function gameInput(a: Args) {
  const input = {
    title: publicStr(a, 'title', { min: 1, max: 30 }),
    courtId: str(a, 'courtId', { min: 1 }),
    date: str(a, 'date'),
    startTime: str(a, 'startTime'),
    endTime: str(a, 'endTime'),
    intensity: oneOf(a, 'intensity', INTENSITIES),
    capacity: int(a, 'capacity', 2, 30, '人數限制需在 2–30 人之間'),
    fee: int(a, 'fee', 0, 5000, '費用需在 0–5000 之間'),
    notes: publicStr(a, 'notes', { max: 500 }),
    isPrivate: a.isPrivate === true,
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Fail('日期格式不正確')
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.endTime)) {
    throw new Fail('時間格式不正確')
  }
  if (input.startTime === input.endTime) throw new Fail('結束時間不能與開始時間相同')
  return input
}

/** Profile fields a user may change, mapped to their column. */
const PROFILE_FIELDS: Record<string, (a: Args) => [string, unknown]> = {
  displayName: (a) => ['display_name', publicStr(a, 'displayName', { min: 1, max: 20 })],
  handle: (a) => {
    const h = publicStr(a, 'handle')
    if (!/^[a-zA-Z0-9_.]{3,20}$/.test(h)) throw new Fail('用戶帳號需為 3–20 個英數字、底線或點')
    return ['handle', h]
  },
  gender: (a) => ['gender', oneOf(a, 'gender', GENDERS)],
  // 選填: null clears it (needs db/schema.sql's nullable height / weight)
  height: (a) => ['height', a.height === null ? null : int(a, 'height', 120, 230, '請輸入 120–230 之間的身高')],
  weight: (a) => ['weight', a.weight === null ? null : int(a, 'weight', 30, 200, '請輸入 30–200 之間的體重')],
  positions: (a) => ['positions', positions(a)],
  intensity: (a) => ['intensity', oneOf(a, 'intensity', INTENSITIES)],
  // a photo picked on the device: the app shrinks it to a small JPEG data URL first
  avatarUrl: (a) => {
    const v = a.avatarUrl
    if (typeof v !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > 150_000) {
      throw new Fail('大頭貼格式不正確或檔案太大')
    }
    return ['avatar_url', v]
  },
  // the old whole-cabinet switch, still sent by app versions from before shoes.is_public; no longer read
  showShoes: (a) => {
    if (typeof a.showShoes !== 'boolean') throw new Fail('showShoes 不正確')
    return ['show_shoes', a.showShoes]
  },
  avatarHue: (a) => ['avatar_hue', int(a, 'avatarHue', 0, 359, '顏色不正確')],
  showBasicInfo: (a) => {
    if (typeof a.showBasicInfo !== 'boolean') throw new Fail('showBasicInfo 不正確')
    return ['show_basic_info', a.showBasicInfo]
  },
}

/* ---------------- actions ---------------- */

const MAX_PLAYLISTS = 30
const MAX_FAVORITE_COURTS = 50
const MAX_SHOES = 30
/** 球員卡收藏 per player: a card is ~250 KB (two JPEGs), so at most ~7.5 MB each. Keep in step with src/lib/playerCard.ts. */
const MAX_CARDS = 30
/** A shoe photo after the app shrank it (≤ 800 px): a JPEG, or a cut-out WebP / PNG (PNG can be a few hundred KB). */
const MAX_SHOE_PHOTO = 900_000

function shoePhoto(a: Args): string {
  const v = a.photo
  if (typeof v !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > MAX_SHOE_PHOTO) {
    throw new Fail('照片格式不正確或檔案太大')
  }
  return v
}

/**
 * The photo's version, which busts its cache. Cut-out photos (the player uploaded one with a transparent
 * background: WebP / PNG) get a 'cut' prefix, which the state turns into Shoe.photoCut. Plain photos are JPEGs.
 */
const photoVersion = (photo: string | null) => (photo ? newId(/^data:image\/(png|webp);/.test(photo) ? 'cut' : 'v') : null)

/** One side of a 球員卡收藏 card as the app renders it: a 1000 × 1400 JPEG (a few hundred KB). */
const MAX_CARD_PICTURE = 2_000_000
const CARD_REPORT_REASONS = ['portrait', 'inappropriate', 'impersonation', 'other'] as const
/** 檢舉 a player or their message. Keep in step with src/components/ReportUser.tsx. */
const USER_REPORT_REASONS = ['harassment', 'inappropriate', 'impersonation', 'scam', 'other'] as const
const USER_REPORT_LABEL: Record<(typeof USER_REPORT_REASONS)[number], string> = {
  harassment: '騷擾', inappropriate: '不當內容', impersonation: '假冒', scam: '詐騙', other: '其他',
}
/** 檢舉 a player may send in 24 hours. */
const MAX_USER_REPORTS_PER_DAY = 20
/**
 * What a 停權 player may still do: leave, clean up after themselves, block, report, and write to the developer
 * (to appeal). Everything that reaches other players or changes what they see is refused.
 */
const ALLOWED_WHILE_SUSPENDED = new Set([
  'savePushSubscription', 'removePushSubscription', 'leaveGame', 'cancelGame', 'removeFriend', 'blockUser', 'unblockUser',
  'reportUser', 'reportCard', 'sendFeedback', 'setResult', 'rateGame', 'answerAppReview', 'removeCard', 'removeShoe', 'removePlaylist', 'withdrawEvent',
  'removeFavoriteCourt', 'unsendMessage', 'hideMessage', 'deleteThread', 'setThreadPinned', 'setThreadMuted',
])

/**
 * 聯繫開發者: 功能建議 / 問題回報 / 其他 (src/pages/Feedback.tsx); app: what a player who doesn't like the app wrote
 * in 評價我們 (src/components/RatingPrompts.tsx). Keep in step with src/pages/Admin.tsx.
 */
const FEEDBACK_KINDS = ['idea', 'bug', 'other', 'app'] as const
const FEEDBACK_LABEL: Record<(typeof FEEDBACK_KINDS)[number], string> = { idea: '功能建議', bug: '問題回報', other: '其他', app: 'App 評價' }
/** 用戶回饋 a player may send in 24 hours. */
const MAX_FEEDBACK_PER_DAY = 10

/** 賽事刊登: a 主視覺 after the app shrank it (≤ 1600 px JPEG). Keep in step with src/lib/events.ts. */
const MAX_EVENT_IMAGE = 2_000_000
/** 賽事刊登 a player may send in 24 hours, and may have waiting for review at once. */
const MAX_EVENTS_PER_DAY = 3
const MAX_EVENTS_PENDING = 3

function eventDate(a: Args, k: string): string | null {
  const v = a[k]
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new Fail('日期格式不正確')
  return v
}

/** The fields of a 賽事刊登 (submitEvent, updateEvent), checked. Only with the organizer's consent (privacy.html 第五條). */
function eventInput(a: Args) {
  if (a.consent !== true) throw new Fail('請先閱讀並同意刊登授權')
  const url = str(a, 'url', { min: 1, max: 500 })
  let link: URL
  try {
    link = new URL(url)
  } catch {
    throw new Fail('賽事連結需為 https:// 開頭的網址')
  }
  if (link.protocol !== 'https:') throw new Fail('賽事連結需為 https:// 開頭的網址')
  const startsOn = eventDate(a, 'startsOn')
  const endsOn = eventDate(a, 'endsOn')
  if (startsOn && endsOn && endsOn < startsOn) throw new Fail('結束日期不能早於開始日期')
  return {
    title: publicStr(a, 'title', { min: 1, max: 30 }),
    subtitle: publicStr(a, 'subtitle', { max: 30 }),
    tagline1: publicStr(a, 'tagline1', { max: 24 }),
    tagline2: publicStr(a, 'tagline2', { max: 24 }),
    organizer: str(a, 'organizer', { min: 1, max: 40 }),
    contact: str(a, 'contact', { min: 1, max: 100 }),
    note: str(a, 'note', { max: 500 }),
    url: link.href,
    startsOn,
    endsOn,
  }
}

/** A new 主視覺 as the app shrank it (a JPEG data URL), or null when none was sent. */
function eventImage(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null
  if (typeof v !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > MAX_EVENT_IMAGE) {
    throw new Fail('主視覺格式不正確或檔案太大')
  }
  return v
}

/** The push for 邀請加入球局 (a game sent in chat). Opens that chat; its own tag, so it doesn't replace the chat's messages. */
function invitePush(title: string, gameTitle: string, from: string, gameId: string) {
  return { title, body: `邀請你加入球局：${gameTitle}`, url: `/#/chat/${from}`, tag: `invite-${gameId}` }
}

/** Push to the admins (but not the sender) about a 賽事刊登. Awaited: a serverless function may be frozen once it responds; pushTo never throws. */
async function notifyAdmins(me: string, title: string, body: string) {
  await Promise.all(admins().filter((x) => x !== me).map((x) => pushTo(x, { title, body, url: '/#/admin', tag: 'event-listing' })))
}

function cardPicture(a: Args, k: 'front' | 'back'): string {
  const v = a[k]
  if (typeof v !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > MAX_CARD_PICTURE) {
    throw new Fail('卡片圖片格式不正確或檔案太大')
  }
  return v
}

/** Collapse runs of spaces so "Book  2" and "Book 2" are the same model. */
const tidy = (v: string) => v.replace(/\s+/g, ' ')
/** Places one player can add as new courts per day. */
const MAX_NEW_PLACES_PER_DAY = 30
const MAX_SHARE_TO = 50

type Handler = (me: string, a: Args) => Promise<unknown>

async function otherUser(id: unknown, me: string): Promise<string> {
  if (typeof id !== 'string' || id === me) throw new Fail('找不到這位球友', 404)
  const rows = await db()`select id from users where id = ${id}`
  if (!rows.length) throw new Fail('找不到這位球友', 404)
  return id
}

/** 封鎖, either way round: nothing passes between the two players. */
async function assertNotBlocked(me: string, other: string, message: string) {
  const rows = await db()`
    select 1 from blocks
    where (blocker_id = ${me} and blocked_id = ${other}) or (blocker_id = ${other} and blocked_id = ${me}) limit 1`
  if (rows.length) throw new Fail(message, 403)
}

async function updateProfile(me: string, patch: Args, complete: boolean) {
  const sets: string[] = []
  const params: unknown[] = [me]
  for (const [key, field] of Object.entries(PROFILE_FIELDS)) {
    if (!(key in patch)) continue
    const [col, value] = field(patch)
    params.push(value)
    sets.push(`${col} = $${params.length}`)
  }
  if (complete) sets.push('profile_complete = true')
  if (!sets.length) return

  // A new photo (a data URL, checked above) goes to Blob storage; the database keeps its URL.
  let newPhoto: string | null = null
  let oldPhoto: unknown = null
  const photoAt = sets.findIndex((s) => s.startsWith('avatar_url ='))
  if (photoAt >= 0) {
    const [row] = await db()`select avatar_url from users where id = ${me}`
    oldPhoto = row?.avatar_url
    newPhoto = await storePhoto(patch.avatarUrl as string, 'avatars')
    params[photoAt + 1] = newPhoto // params[0] is me
  }
  try {
    await db().query(`update users set ${sets.join(', ')} where id = $1`, params)
  } catch (e) {
    await removePhoto(newPhoto)
    if (isUniqueViolation(e, 'users_handle_lower')) throw new Fail('這個用戶帳號已經有人使用')
    throw e
  }
  if (newPhoto) await removePhoto(oldPhoto)
}

/** 球局評分: asked from when a game ends until this long after (src/components/RatingPrompts.tsx). */
const RATE_WITHIN_S = 7 * 86_400
/** 球局評分: the push goes out this long after the game ends. */
const RATE_PUSH_AFTER_S = 30 * 60

/** Have QStash call back (ratePrompt) 30 minutes after a game ends, for the 球局評分 push. Never throws. */
async function scheduleRatePrompt(gameId: string, g: { date: string; startTime: string; endTime: string }) {
  try {
    const { end } = gameTimes(g.date, g.startTime, g.endTime)
    await scheduleCallbacks(`rate-${gameId}`, { type: 'ratePrompt', gameId }, [end + RATE_PUSH_AFTER_S])
  } catch (e) {
    console.error('scheduleRatePrompt failed', e)
  }
}

/**
 * QStash, 30 minutes after a game ended: ask its players to rate it (球局評分), unless they already did or are in
 * the app (it asks them itself). A callback left from before the game's time was changed does nothing.
 */
async function ratePrompt(gameId: string) {
  const sql = db()
  const [g] = (await sql`select title, date, start_time, end_time from games where id = ${gameId}`) as {
    title: string; date: string; start_time: string; end_time: string
  }[]
  if (!g) return
  const { end } = gameTimes(g.date, g.start_time, g.end_time)
  if (Math.abs(Date.now() / 1000 - (end + RATE_PUSH_AFTER_S)) > 10 * 60) return
  const [{ n }] = (await sql`select count(*)::int as n from game_players where game_id = ${gameId}`) as { n: number }[]
  if (n < 2) return // a game nobody else joined isn't rated
  const players = (await sql`
    select p.user_id from game_players p
    where p.game_id = ${gameId}
      and not exists (select 1 from game_ratings r where r.game_id = ${gameId} and r.user_id = p.user_id)`) as { user_id: string }[]
  await Promise.all(
    players.map((p) =>
      pushIfAway(p.user_id, { title: '為剛剛的球局評分', body: `「${g.title}」已結束，為這場球局評分，並認識一起打球的球友吧！`, url: '/#/notifications', tag: `rate-${gameId}` }),
    ),
  )
}

const actions: Record<string, Handler> = {
  async completeProfile(me, a) {
    // height and weight are 選填 (null, or left out)
    for (const k of ['displayName', 'gender', 'positions', 'intensity']) {
      if (!(k in a)) throw new Fail('請填寫完整的球員資料')
    }
    await updateProfile(me, a, true)
  },

  async updateMe(me, a) {
    await updateProfile(me, a, false)
  },

  async createGame(me, a) {
    const g = gameInput(a)
    const id = newId('g')
    const sql = db()
    try {
      await sql.transaction([
        sql`insert into games (id, title, host_id, court_id, date, start_time, end_time, intensity, capacity, fee, notes, is_private)
            values (${id}, ${g.title}, ${me}, ${g.courtId}, ${g.date}, ${g.startTime}, ${g.endTime},
                    ${g.intensity}, ${g.capacity}, ${g.fee}, ${g.notes}, ${g.isPrivate})`,
        sql`insert into game_players (game_id, user_id) values (${id}, ${me})`,
      ])
    } catch (e) {
      if ((e as { code?: string }).code === '23503') throw new Fail('找不到這個球場')
      throw e
    }
    // 球局評分's push, 30 minutes after it ends. Awaited: a serverless function may be frozen once it responds.
    await scheduleRatePrompt(id, g)
    return id
  },

  async updateGame(me, a) {
    const id = str(a, 'id')
    const g = gameInput(a)
    const sql = db()
    const [game] = await sql`
      select host_id, date, start_time, end_time, court_id,
             (select count(*)::int from game_players where game_id = ${id}) as players
      from games where id = ${id}`
    if (!game) throw new Fail('找不到這個球局', 404)
    if (game.host_id !== me) throw new Fail('只有發起人可以編輯這個球局', 403)
    if (g.capacity < game.players) throw new Fail(`目前已有 ${game.players} 人報名，人數上限不能更少`)
    await sql`
      update games set title = ${g.title}, court_id = ${g.courtId}, date = ${g.date}, start_time = ${g.startTime},
        end_time = ${g.endTime}, intensity = ${g.intensity}, capacity = ${g.capacity}, fee = ${g.fee}, notes = ${g.notes},
        is_private = ${g.isPrivate}
      where id = ${id} and host_id = ${me}`
    // 球局倒數 on players' phones. Awaited: a serverless function may be frozen as soon as it responds; never throws.
    await Promise.all([updateCountdowns(id), scheduleTicks(id), scheduleRatePrompt(id, g)])
    // 球局異動: the players hear of a new day, time or place (not of a new title or notes)
    const moved = game.date !== g.date || game.start_time !== g.startTime || game.end_time !== g.endTime || game.court_id !== g.courtId
    if (moved) {
      const players = await sql`select user_id from game_players where game_id = ${id} and user_id <> ${me}`
      const when = `${Number(g.date.slice(5, 7))}/${Number(g.date.slice(8))} ${g.startTime}–${g.endTime}`
      const ids = players.map((p) => p.user_id as string)
      await Promise.all([
        addGameNotices(ids, id, 'changed', g.title, when),
        notifyPlayers(ids, {
          title: '球局異動', body: `「${g.title}」改為 ${when}，請與發起者確認時間與地點`, url: `/#/game/${id}`, tag: `game-${id}`,
        }),
      ])
    }
  },

  async cancelGame(me, a) {
    const id = str(a, 'id')
    // the 球局倒數 to tell, read before the game (and its tokens) are gone
    const [countdown, tokens, players] = await Promise.all([
      countdownOf(id),
      tokensOf(id),
      db()`select user_id from game_players where game_id = ${id} and user_id <> ${me}`,
    ])
    const rows = await db()`delete from games where id = ${id} and host_id = ${me} returning id, title, date, start_time`
    if (!rows.length) throw new Fail('只有發起人可以取消這個球局', 403)
    await endCountdowns(tokens, countdown, true)
    // 球局已取消: the game is gone from their app, so a push is the only way they hear of it
    const g = rows[0] as { title: string; date: string; start_time: string }
    const ids = players.map((p) => p.user_id as string)
    const when = `${Number(g.date.slice(5, 7))}/${Number(g.date.slice(8))} ${g.start_time}`
    await Promise.all([
      addGameNotices(ids, id, 'cancelled', g.title, when),
      notifyPlayers(ids, { title: '球局已取消', body: `「${g.title}」（${when}）已被發起人取消`, url: '/#/notifications', tag: `game-${id}` }),
    ])
  },

  async joinGame(me, a) {
    const id = str(a, 'id')
    const sql = db()
    const [host] = (await sql`select host_id from games where id = ${id}`) as { host_id: string }[]
    if (host && host.host_id !== me) await assertNotBlocked(me, host.host_id, '無法加入這場球局')
    // Lock the game row so two people can't take the last spot at the same time.
    const [, added, [state]] = await sql.transaction([
      sql`select id from games where id = ${id} for update`,
      sql`insert into game_players (game_id, user_id)
          select g.id, ${me} from games g
          where g.id = ${id} and (select count(*) from game_players p where p.game_id = g.id) < g.capacity
          on conflict do nothing
          returning user_id`,
      sql`select exists(select 1 from games where id = ${id}) as found,
                 exists(select 1 from game_players where game_id = ${id} and user_id = ${me}) as joined,
                 (select host_id from games where id = ${id}) as host,
                 (select title from games where id = ${id}) as title,
                 (select display_name from users where id = ${me}) as name`,
    ])
    if (!state.found) throw new Fail('找不到這個球局', 404)
    if (!state.joined) throw new Fail('球局已額滿')
    // 通知 the host, only when this call is what added the player (not a repeat tap).
    // Pushed even while the host is in the app: the app has no banner of its own for 通知.
    if (added.length && state.host !== me) {
      // Awaited: a serverless function may be frozen as soon as it responds. pushTo never throws.
      await pushTo(state.host, {
        title: state.name ?? 'HOOPERALLY.',
        body: `加入你的球局：${state.title}`,
        url: '/#/notifications',
        tag: `join-${id}`,
      })
    }
    if (added.length) await updateCountdowns(id)
  },

  async leaveGame(me, a) {
    const id = str(a, 'id')
    const left = await db()`
      delete from game_players p using games g
      where p.game_id = g.id and g.id = ${id} and p.user_id = ${me} and g.host_id <> ${me}
      returning p.user_id`
    if (!left.length) return
    // their own 球局倒數 comes down; everyone else's shows one player fewer
    await endCountdowns(await tokensOf(id, me), await countdownOf(id))
    await updateCountdowns(id)
  },

  /** 球局倒數: this phone's Live Activity for a game the player is in, so changes to the game reach it. */
  async saveLiveActivity(me, a) {
    const gameId = str(a, 'gameId')
    const token = str(a, 'token', { min: 32, max: 400 })
    if (!/^[0-9a-f]+$/i.test(token)) throw new Fail('token 不正確')
    const sql = db()
    const rows = await sql`
      insert into live_activities (token, user_id, game_id)
      select ${token}, ${me}, ${gameId}
      where exists(select 1 from game_players where game_id = ${gameId} and user_id = ${me})
      on conflict (token) do update set user_id = excluded.user_id, game_id = excluded.game_id
      returning token`
    if (!rows.length) throw new Fail('只能倒數你有參加的球局')
    // countdowns end within a day of their game: clear out the old ones
    await sql`delete from live_activities where created_at < now() - interval '2 days'`
    // pushed again when it starts and ends, so it changes even with the app closed
    await scheduleTicks(gameId)
  },

  async setResult(me, a) {
    const gameId = str(a, 'gameId')
    // 球局倒數's W / L buttons (iOS Live Activity) report for the account whose game it is, which may not be
    // the one active on the phone (多帳號): only an account signed in on this device (from the cookie, below).
    if (a.userId !== undefined && a.userId !== me) {
      const userId = str(a, 'userId')
      if (!((a.deviceAccounts as string[] | undefined) ?? []).includes(userId)) throw new Fail('這個帳號沒有登入這支手機', 403)
      me = userId
    }
    const sql = db()
    if (a.result === null) {
      await sql`delete from results where user_id = ${me} and game_id = ${gameId}`
      return
    }
    const result = oneOf(a, 'result', ['win', 'loss'])
    const rows = await sql`
      insert into results (user_id, game_id, result)
      select ${me}, ${gameId}, ${result}
      where exists(select 1 from game_players where game_id = ${gameId} and user_id = ${me})
      on conflict (user_id, game_id) do update set result = excluded.result
      returning game_id`
    if (!rows.length) throw new Fail('只能回報你有參加的球局')
  },

  async sendFriendRequest(me, a) {
    const to = await otherUser(a.toId, me)
    await assertNotBlocked(me, to, '無法加這位球友為好友')
    const sql = db()
    const rows = await sql`
      insert into friendships (pair_key, from_id, to_id, status)
      values (${threadKeyOf(me, to)}, ${me}, ${to}, 'pending')
      on conflict (pair_key) do nothing
      returning pair_key`
    if (!rows.length) return
    const [sender] = (await sql`select display_name from users where id = ${me}`) as { display_name: string }[]
    // 通知: pushed even while in the app (it has no banner for these). Awaited: a serverless function may be
    // frozen as soon as it responds. pushTo never throws.
    await pushTo(to, {
      title: sender?.display_name ?? 'HOOPERALLY.',
      body: '想加你為好友',
      url: '/#/notifications',
      tag: `friend-${me}`,
    })
  },

  async acceptFriend(me, a) {
    const from = str(a, 'fromId')
    await assertNotBlocked(me, from, '無法加這位球友為好友')
    const sql = db()
    const rows = await sql`
      update friendships set status = 'accepted', accepted_at = now()
      where pair_key = ${threadKeyOf(me, from)} and to_id = ${me} and status = 'pending'
      returning pair_key`
    if (!rows.length) throw new Fail('找不到這個好友邀請', 404)
    const [accepter] = (await sql`select display_name from users where id = ${me}`) as { display_name: string }[]
    // 通知: pushed even while in the app. Awaited: a serverless function may be frozen as soon as it responds. pushTo never throws.
    await pushTo(from, {
      title: accepter?.display_name ?? 'HOOPERALLY.',
      body: '接受了你的好友邀請',
      url: '/#/notifications',
      tag: `friend-${me}`,
    })
  },

  async removeFriend(me, a) {
    const other = str(a, 'otherId')
    await db()`delete from friendships where pair_key = ${threadKeyOf(me, other)}`
  },

  /**
   * 認識新球友 (after 球局評分): friend several players of a game at once. A request from them is accepted; anyone
   * already a friend, already asked, blocked either way or 停權 is skipped. Resolves to how many were sent or accepted.
   */
  async addGameFriends(me, a) {
    const gameId = str(a, 'gameId')
    const ids = a.toIds
    if (!Array.isArray(ids) || !ids.length || ids.length > 30 || ids.some((x) => typeof x !== 'string')) throw new Fail('請選擇球友')
    const sql = db()
    // only players of a game the sender played in
    const rows = (await sql`
      select p.user_id from game_players p join users u on u.id = p.user_id
      where p.game_id = ${gameId} and p.user_id = any(${ids}) and p.user_id <> ${me} and u.suspended_at is null
        and exists (select 1 from game_players mine where mine.game_id = ${gameId} and mine.user_id = ${me})
        and not exists (select 1 from blocks b where (b.blocker_id = ${me} and b.blocked_id = p.user_id) or (b.blocker_id = p.user_id and b.blocked_id = ${me}))`) as { user_id: string }[]
    const [sender] = (await sql`select display_name from users where id = ${me}`) as { display_name: string }[]
    let done = 0
    for (const { user_id: to } of rows) {
      const key = threadKeyOf(me, to)
      const accepted = await sql`
        update friendships set status = 'accepted', accepted_at = now()
        where pair_key = ${key} and to_id = ${me} and status = 'pending' returning pair_key`
      if (accepted.length) {
        done++
        await pushTo(to, { title: sender?.display_name ?? 'HOOPERALLY.', body: '接受了你的好友邀請', url: '/#/notifications', tag: `friend-${me}` })
        continue
      }
      const sent = await sql`
        insert into friendships (pair_key, from_id, to_id, status) values (${key}, ${me}, ${to}, 'pending')
        on conflict (pair_key) do nothing returning pair_key`
      if (!sent.length) continue
      done++
      // Awaited: a serverless function may be frozen as soon as it responds. pushTo never throws.
      await pushTo(to, { title: sender?.display_name ?? 'HOOPERALLY.', body: '想加你為好友', url: '/#/notifications', tag: `friend-${me}` })
    }
    return done
  },

  /**
   * 球局評分: 1–5 for a game one played in, once it ended (up to 7 days after). score null: closed without rating,
   * so it isn't asked again. Can't be changed once sent.
   */
  async rateGame(me, a) {
    const gameId = str(a, 'gameId')
    const score = a.score === null ? null : int(a, 'score', 1, 5, '請選擇 1–5 分')
    const sql = db()
    const [g] = (await sql`
      select g.host_id, g.date, g.start_time, g.end_time from games g
      where g.id = ${gameId} and exists (select 1 from game_players p where p.game_id = g.id and p.user_id = ${me})`) as {
      host_id: string; date: string; start_time: string; end_time: string
    }[]
    if (!g) throw new Fail('只能評分你有參加的球局', 404)
    const { end } = gameTimes(g.date, g.start_time, g.end_time)
    const now = Date.now() / 1000
    if (now < end - 60) throw new Fail('球局結束後才能評分')
    if (now > end + RATE_WITHIN_S + 86_400) throw new Fail('這場球局已超過評分期限')
    await sql`
      insert into game_ratings (game_id, user_id, host_id, score) values (${gameId}, ${me}, ${g.host_id}, ${score})
      on conflict (game_id, user_id) do nothing`
  },

  /** 評價我們: the player's answer (up: likes the app, down: doesn't, dismiss: closed it). Asked again in 90 days unless up. */
  async answerAppReview(me, a) {
    const answer = oneOf(a, 'answer', ['up', 'down', 'dismiss'])
    await db()`update users set app_review_at = now(), app_review_answer = ${answer} where id = ${me}`
  },

  /** 封鎖: also ends any friendship or friend request between the two. */
  async blockUser(me, a) {
    const other = await otherUser(a.userId, me)
    const sql = db()
    await sql.transaction([
      sql`insert into blocks (blocker_id, blocked_id) values (${me}, ${other}) on conflict do nothing`,
      sql`delete from friendships where pair_key = ${threadKeyOf(me, other)}`,
    ])
  },

  async unblockUser(me, a) {
    const other = str(a, 'userId')
    await db()`delete from blocks where blocker_id = ${me} and blocked_id = ${other}`
  },

  async sendMessage(me, a) {
    const to = await otherUser(a.toId, me)
    await assertNotBlocked(me, to, '無法傳訊息給這位球友')
    const kind = oneOf(a, 'kind', ['text', 'game'])
    const text = kind === 'text' ? publicStr(a, 'text', { min: 1, max: 1000 }) : ''
    const gameId = kind === 'game' ? str(a, 'gameId', { min: 1 }) : null
    // 回覆: only to a message of this same conversation
    let replyTo: string | null = null
    if (kind === 'text' && a.replyToId !== undefined && a.replyToId !== null) {
      replyTo = str(a, 'replyToId', { min: 1, max: 100 })
      const found = await db()`select 1 from messages where id = ${replyTo} and thread_key = ${threadKeyOf(me, to)}`
      if (!found.length) throw new Fail('要回覆的訊息已不存在', 404)
    }
    let gameTitle = ''
    if (gameId) {
      const rows = await db()`select title from games where id = ${gameId}`
      if (!rows.length) throw new Fail('找不到這個球局', 404)
      gameTitle = (rows[0] as { title: string }).title
    }
    await db()`
      insert into messages (id, thread_key, from_id, to_id, kind, text, game_id, reply_to_id)
      values (${newId('m')}, ${threadKeyOf(me, to)}, ${me}, ${to}, ${kind}, ${text}, ${gameId}, ${replyTo})`

    // Awaited: a serverless function may be frozen as soon as it responds. Neither push throws.
    const [sender] = (await db()`select display_name from users where id = ${me}`) as { display_name: string }[]
    const title = sender?.display_name ?? 'HOOPERALLY.'
    // 靜音: they turned this conversation's pushes off
    if ((await mutedBy([to], me)).has(to)) return
    // 邀請加入球局 is a 通知: pushed even while in the app. A text message only when away (the app shows its own banner).
    if (kind === 'game') await pushTo(to, invitePush(title, gameTitle, me, gameId!))
    else
      await pushIfAway(to, {
        title,
        body: [...text].length > 120 ? [...text].slice(0, 120).join('') + '…' : text,
        url: `/#/chat/${me}`,
        tag: `chat-${me}`,
        stack: true,
      })
  },

  /** 分享: send one game to several players at once (one request, one state reload, pushes in parallel). */
  async shareGame(me, a) {
    const gameId = str(a, 'gameId', { min: 1 })
    const raw = a.toIds
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_SHARE_TO || raw.some((x) => typeof x !== 'string' || x === me)) {
      throw new Fail('請選擇要分享的球友')
    }
    const toIds = [...new Set(raw as string[])]
    const sql = db()
    const [games, users, senders] = await sql.transaction([
      sql`select title from games where id = ${gameId}`,
      sql`select id from users where id = any(${toIds})`,
      sql`select display_name from users where id = ${me}`,
    ])
    if (!games.length) throw new Fail('找不到這個球局', 404)
    if (users.length !== toIds.length) throw new Fail('找不到這位球友', 404)
    const blocked = await sql`
      select 1 from blocks
      where (blocker_id = ${me} and blocked_id = any(${toIds})) or (blocked_id = ${me} and blocker_id = any(${toIds})) limit 1`
    if (blocked.length) throw new Fail('無法分享給其中幾位球友', 403)
    const title = (games[0] as { title: string }).title
    const sender = (senders[0] as { display_name: string } | undefined)?.display_name ?? 'HOOPERALLY.'

    await sql.transaction(
      toIds.map((to) => sql`
        insert into messages (id, thread_key, from_id, to_id, kind, text, game_id)
        values (${newId('m')}, ${threadKeyOf(me, to)}, ${me}, ${to}, 'game', '', ${gameId})`),
    )
    // 邀請加入球局 is a 通知: pushed even while in the app. Awaited: a serverless function may be frozen as soon as it responds.
    const muted = await mutedBy(toIds, me)
    await Promise.all(toIds.filter((to) => !muted.has(to)).map((to) => pushTo(to, invitePush(sender, title, me, gameId))))
  },

  /**
   * 分享球員卡: send one of your own 球員卡收藏 cards to several players in chat. Public or not, they
   * see it until it's deleted. A chat message, so pushed only to those away from the app.
   */
  async shareCard(me, a) {
    const cardId = str(a, 'cardId', { min: 1 })
    const raw = a.toIds
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_SHARE_TO || raw.some((x) => typeof x !== 'string' || x === me)) {
      throw new Fail('請選擇要分享的球友')
    }
    const toIds = [...new Set(raw as string[])]
    const sql = db()
    const [cards, users, senders] = await sql.transaction([
      sql`select hidden from player_cards where id = ${cardId} and user_id = ${me}`,
      sql`select id from users where id = any(${toIds})`,
      sql`select display_name from users where id = ${me}`,
    ])
    if (!cards.length) throw new Fail('找不到這張球員卡', 404)
    if ((cards[0] as { hidden: boolean }).hidden) throw new Fail('這張卡因檢舉已被下架，無法分享', 403)
    if (users.length !== toIds.length) throw new Fail('找不到這位球友', 404)
    const blocked = await sql`
      select 1 from blocks
      where (blocker_id = ${me} and blocked_id = any(${toIds})) or (blocked_id = ${me} and blocker_id = any(${toIds})) limit 1`
    if (blocked.length) throw new Fail('無法分享給其中幾位球友', 403)
    const sender = (senders[0] as { display_name: string } | undefined)?.display_name ?? 'HOOPERALLY.'

    await sql.transaction(
      toIds.map((to) => sql`
        insert into messages (id, thread_key, from_id, to_id, kind, text, card_id)
        values (${newId('m')}, ${threadKeyOf(me, to)}, ${me}, ${to}, 'card', '', ${cardId})`),
    )
    // Awaited: a serverless function may be frozen as soon as it responds.
    const muted = await mutedBy(toIds, me)
    await Promise.all(toIds.filter((to) => !muted.has(to)).map((to) => pushIfAway(to, { title: sender, body: '分享了一張球員卡', url: `/#/chat/${me}`, tag: `chat-${me}`, stack: true })))
  },

  /**
   * 轉傳: a copy of one message of my conversations (mine or theirs: text, game or card) to several players.
   * A chat message, so pushed only to those away from the app.
   */
  async forwardMessage(me, a) {
    const messageId = str(a, 'messageId', { min: 1, max: 100 })
    const raw = a.toIds
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_SHARE_TO || raw.some((x) => typeof x !== 'string' || x === me)) {
      throw new Fail('請選擇要轉傳的球友')
    }
    const toIds = [...new Set(raw as string[])]
    const sql = db()
    const [found, users, senders] = await sql.transaction([
      sql`
        select m.kind, m.text, m.game_id, m.card_id, c.hidden from messages m left join player_cards c on c.id = m.card_id
        where m.id = ${messageId} and (m.from_id = ${me} or m.to_id = ${me})`,
      sql`select id from users where id = any(${toIds})`,
      sql`select display_name from users where id = ${me}`,
    ])
    const m = found[0] as { kind: string; text: string; game_id: string | null; card_id: string | null; hidden: boolean | null } | undefined
    if (!m) throw new Fail('找不到這則訊息', 404)
    if (m.kind === 'game' && !m.game_id) throw new Fail('這場球局已取消，無法轉傳', 404)
    if (m.kind === 'card' && (!m.card_id || m.hidden)) throw new Fail('這張球員卡已刪除，無法轉傳', 404)
    if (users.length !== toIds.length) throw new Fail('找不到這位球友', 404)
    const blocked = await sql`
      select 1 from blocks
      where (blocker_id = ${me} and blocked_id = any(${toIds})) or (blocked_id = ${me} and blocker_id = any(${toIds})) limit 1`
    if (blocked.length) throw new Fail('無法轉傳給其中幾位球友', 403)
    const sender = (senders[0] as { display_name: string } | undefined)?.display_name ?? 'HOOPERALLY.'

    await sql.transaction(
      toIds.map((to) => sql`
        insert into messages (id, thread_key, from_id, to_id, kind, text, game_id, card_id)
        values (${newId('m')}, ${threadKeyOf(me, to)}, ${me}, ${to}, ${m.kind}, ${m.text}, ${m.game_id}, ${m.card_id})`),
    )
    const body = m.kind === 'game' ? '轉傳了一場球局' : m.kind === 'card' ? '分享了一張球員卡' : [...m.text].length > 120 ? [...m.text].slice(0, 120).join('') + '…' : m.text
    // Awaited: a serverless function may be frozen as soon as it responds.
    const muted = await mutedBy(toIds, me)
    await Promise.all(toIds.filter((to) => !muted.has(to)).map((to) => pushIfAway(to, { title: sender, body, url: `/#/chat/${me}`, tag: `chat-${me}`, stack: true })))
  },

  /** 刪除對話: every message of the conversation so far is hidden for me (a new one shows it again); 置頂 goes too. */
  async deleteThread(me, a) {
    const other = str(a, 'otherId', { min: 1, max: 100 })
    const sql = db()
    await sql.transaction([
      sql`
        insert into message_hidden (user_id, message_id)
        select ${me}, id from messages where thread_key = ${threadKeyOf(me, other)}
        on conflict do nothing`,
      sql`update thread_settings set pinned_at = null where user_id = ${me} and other_id = ${other}`,
    ])
  },

  /** 置頂 / 取消置頂 a conversation. */
  async setThreadPinned(me, a) {
    const other = await otherUser(a.otherId, me)
    const pinned = optBool(a, 'pinned')
    await db()`
      insert into thread_settings (user_id, other_id, pinned_at) values (${me}, ${other}, ${pinned ? new Date() : null})
      on conflict (user_id, other_id) do update set pinned_at = excluded.pinned_at`
  },

  /** 靜音 / 取消靜音: no push for this conversation's messages and invites. */
  async setThreadMuted(me, a) {
    const other = await otherUser(a.otherId, me)
    const muted = optBool(a, 'muted')
    await db()`
      insert into thread_settings (user_id, other_id, muted) values (${me}, ${other}, ${muted})
      on conflict (user_id, other_id) do update set muted = excluded.muted`
  },

  /** 收回: a message I sent goes for both of us (a 檢舉 of it keeps what it said). */
  async unsendMessage(me, a) {
    const messageId = str(a, 'messageId', { min: 1, max: 100 })
    const rows = await db()`delete from messages where id = ${messageId} and from_id = ${me} returning id`
    if (!rows.length) throw new Fail('找不到這則訊息', 404)
  },

  /** 為自己刪除: I no longer see this message of one of my conversations; the other player still does. */
  async hideMessage(me, a) {
    const messageId = str(a, 'messageId', { min: 1, max: 100 })
    const rows = await db()`
      insert into message_hidden (user_id, message_id)
      select ${me}, id from messages where id = ${messageId} and (from_id = ${me} or to_id = ${me})
      on conflict do nothing returning message_id`
    if (!rows.length) {
      const seen = await db()`select 1 from message_hidden where user_id = ${me} and message_id = ${messageId}`
      if (!seen.length) throw new Fail('找不到這則訊息', 404)
    }
  },

  /**
   * This browser / phone turned notifications on (or is confirming it still has them): it gets them for
   * every account signed in on it (多帳號), and stops getting those of accounts no longer signed in there.
   * `deviceAccounts` is set by POST below from the session cookie, never by the client.
   */
  async savePushSubscription(me, a) {
    const endpoint = str(a, 'endpoint', { min: 1, max: 1000 })
    // The iOS app saves its APNs device token as "apns:<hex>", with no Web Push keys (src/lib/push.ts).
    const apns = endpoint.startsWith('apns:')
    if (apns ? !/^apns:[0-9a-f]{32,200}$/i.test(endpoint) : !/^https:\/\//.test(endpoint)) throw new Fail('endpoint 不正確')
    const p256dh = apns ? '' : str(a, 'p256dh', { min: 1, max: 200 })
    const auth = apns ? '' : str(a, 'auth', { min: 1, max: 100 })
    const ids = [...new Set([me, ...((a.deviceAccounts as string[] | undefined) ?? [])])]
    const sql = db()
    await sql`delete from push_subscriptions where endpoint = ${endpoint} and not (user_id = any(${ids}))`
    await sql`
      insert into push_subscriptions (endpoint, user_id, p256dh, auth)
      select ${endpoint}, id, ${p256dh}, ${auth} from users where id = any(${ids})
      on conflict (endpoint, user_id) do update set p256dh = excluded.p256dh, auth = excluded.auth`
  },

  /** Notifications turned off on this browser / phone, or the last account signing out of it: for every account on it. */
  async removePushSubscription(me, a) {
    const endpoint = str(a, 'endpoint', { min: 1, max: 1000 })
    const ids = [...new Set([me, ...((a.deviceAccounts as string[] | undefined) ?? [])])]
    await db()`delete from push_subscriptions where endpoint = ${endpoint} and user_id = any(${ids})`
  },

  /** 球局歌單: import a Spotify / Apple Music / YouTube Music playlist or album from its link. The first one becomes the default. */
  async addPlaylist(me, a) {
    const link = str(a, 'url', { min: 1, max: 500 })
    const isPublic = optBool(a, 'isPublic')
    let item
    try {
      item = await resolveMusicLink(link)
    } catch (e) {
      if (e instanceof MusicLinkError) throw new Fail(e.message)
      throw e
    }
    const sql = db()
    const [{ count }] = await sql`select count(*)::int as count from playlists where user_id = ${me}`
    if (count >= MAX_PLAYLISTS) throw new Fail(`最多只能加入 ${MAX_PLAYLISTS} 個歌單`)
    const id = newId('pl')
    try {
      await sql`
        insert into playlists (id, user_id, service, kind, external_id, url, title, cover_url, is_default, is_public)
        values (${id}, ${me}, ${item.service}, ${item.kind}, ${item.id}, ${item.url}, ${item.title}, ${item.cover ?? null},
                not exists(select 1 from playlists where user_id = ${me} and is_default), ${isPublic})`
    } catch (e) {
      if (isUniqueViolation(e, 'playlists_user_item')) throw new Fail('這個歌單已經在你的列表裡了')
      throw e
    }
    return id
  },

  /** Show a playlist on your HOOPER 檔案, or stop showing it. */
  async setPlaylistPublic(me, a) {
    const id = str(a, 'id')
    if (typeof a.isPublic !== 'boolean') throw new Fail('isPublic 不正確')
    const rows = await db()`update playlists set is_public = ${a.isPublic} where id = ${id} and user_id = ${me} returning id`
    if (!rows.length) throw new Fail('找不到這個歌單', 404)
  },

  async setDefaultPlaylist(me, a) {
    const id = str(a, 'id')
    const sql = db()
    const [, rows] = await sql.transaction([
      sql`update playlists set is_default = false
          where user_id = ${me} and is_default and id <> ${id}
            and exists(select 1 from playlists where id = ${id} and user_id = ${me})`,
      sql`update playlists set is_default = true where id = ${id} and user_id = ${me} returning id`,
    ])
    if (!rows.length) throw new Fail('找不到這個歌單', 404)
  },

  async removePlaylist(me, a) {
    const id = str(a, 'id')
    const sql = db()
    // Removing the default hands it to the oldest remaining playlist.
    await sql.transaction([
      sql`delete from playlists where id = ${id} and user_id = ${me}`,
      sql`update playlists set is_default = true
          where id = (select id from playlists where user_id = ${me} order by created_at limit 1)
            and not exists(select 1 from playlists where user_id = ${me} and is_default)`,
    ])
  },

  /**
   * Save a place the player picked on Google Maps as a court, so games and 收藏球場 can use it.
   * One court per Google place: picking a place someone already added returns that court.
   */
  async addPlace(me, a) {
    const placeId = str(a, 'placeId', { min: 1, max: 300 })
    const name = publicStr(a, 'name', { min: 1, max: 60 })
    const address = str(a, 'address', { max: 200 })
    const lat = num(a, 'lat', -90, 90)
    const lng = num(a, 'lng', -180, 180)
    const sql = db()
    const [existing] = await sql`select id from courts where place_id = ${placeId}`
    if (existing) return existing.id as string
    const [{ count }] = await sql`
      select count(*)::int as count from courts where created_by = ${me} and created_at > now() - interval '1 day'`
    if (count >= MAX_NEW_PLACES_PER_DAY) throw new Fail('今天新增的地點太多了，明天再試')
    // Halls and sports centres are indoors; anything else is taken as an outdoor court.
    const indoor = /館|運動中心|中心|室內|gym/i.test(name)
    const hue = Math.floor(Math.random() * 360)
    const [row] = await sql`
      insert into courts (id, name, address, lat, lng, indoor, hue, place_id, created_by)
      values (${newId('c')}, ${name}, ${address}, ${lat}, ${lng}, ${indoor}, ${hue}, ${placeId}, ${me})
      on conflict (place_id) do update set name = courts.name
      returning id`
    return row.id as string
  },

  /** 收藏球場: save a court. The first one becomes the default. Saving one twice is a no-op. */
  async addFavoriteCourt(me, a) {
    const courtId = str(a, 'courtId')
    const sql = db()
    const [court] = await sql`select 1 from courts where id = ${courtId}`
    if (!court) throw new Fail('找不到這個球場', 404)
    const [{ count }] = await sql`select count(*)::int as count from favorite_courts where user_id = ${me}`
    if (count >= MAX_FAVORITE_COURTS) throw new Fail(`最多只能收藏 ${MAX_FAVORITE_COURTS} 個球場`)
    await sql`
      insert into favorite_courts (user_id, court_id, is_default)
      values (${me}, ${courtId}, not exists(select 1 from favorite_courts where user_id = ${me} and is_default))
      on conflict (user_id, court_id) do nothing`
  },

  async setDefaultFavoriteCourt(me, a) {
    const courtId = str(a, 'courtId')
    const sql = db()
    const [, rows] = await sql.transaction([
      sql`update favorite_courts set is_default = false
          where user_id = ${me} and is_default and court_id <> ${courtId}
            and exists(select 1 from favorite_courts where user_id = ${me} and court_id = ${courtId})`,
      sql`update favorite_courts set is_default = true where user_id = ${me} and court_id = ${courtId} returning court_id`,
    ])
    if (!rows.length) throw new Fail('找不到這個球場', 404)
  },

  async removeFavoriteCourt(me, a) {
    const courtId = str(a, 'courtId')
    const sql = db()
    // Removing the default hands it to the oldest remaining one.
    await sql.transaction([
      sql`delete from favorite_courts where user_id = ${me} and court_id = ${courtId}`,
      sql`update favorite_courts set is_default = true
          where user_id = ${me}
            and court_id = (select court_id from favorite_courts where user_id = ${me} order by created_at limit 1)
            and not exists(select 1 from favorite_courts where user_id = ${me} and is_default)`,
    ])
  },

  /** 實戰球鞋櫃: add a pair. The first one becomes the 主戰球鞋. */
  async addShoe(me, a) {
    const brand = tidy(publicStr(a, 'brand', { min: 1, max: 24 }))
    const model = tidy(publicStr(a, 'model', { min: 1, max: 40 }))
    const photo = a.photo == null ? null : shoePhoto(a)
    const isPublic = optBool(a, 'isPublic')
    const sql = db()
    const [{ count }] = await sql`select count(*)::int as count from shoes where user_id = ${me}`
    if (count >= MAX_SHOES) throw new Fail(`球鞋櫃最多放 ${MAX_SHOES} 雙鞋`)
    const id = newId('sh')
    // the photo goes to Blob storage, the database keeps its URL (photo_v still says whether it is a cut-out)
    const url = photo ? await storePhoto(photo, 'shoes') : null
    try {
      await sql`
        insert into shoes (id, user_id, brand, model, photo, photo_v, is_default, is_public)
        values (${id}, ${me}, ${brand}, ${model}, ${url}, ${photoVersion(photo)},
                not exists(select 1 from shoes where user_id = ${me} and is_default), ${isPublic})`
    } catch (e) {
      await removePhoto(url)
      throw e
    }
    return id
  },

  /** Change brand / model, and the photo: a new one, null to remove it, or left out to keep it. */
  async updateShoe(me, a) {
    const id = str(a, 'id')
    const brand = tidy(publicStr(a, 'brand', { min: 1, max: 24 }))
    const model = tidy(publicStr(a, 'model', { min: 1, max: 40 }))
    const sql = db()
    if (a.photo === undefined) {
      const rows = await sql`update shoes set brand = ${brand}, model = ${model} where id = ${id} and user_id = ${me} returning id`
      if (!rows.length) throw new Fail('找不到這雙鞋', 404)
      return
    }
    const photo = a.photo === null ? null : shoePhoto(a)
    // check the pair is yours before storing anything
    const [old] = await sql`select photo from shoes where id = ${id} and user_id = ${me}`
    if (!old) throw new Fail('找不到這雙鞋', 404)
    const url = photo ? await storePhoto(photo, 'shoes') : null
    const rows = await sql`
      update shoes set brand = ${brand}, model = ${model}, photo = ${url}, photo_v = ${photoVersion(photo)}
      where id = ${id} and user_id = ${me} returning id`
    if (!rows.length) {
      await removePhoto(url)
      throw new Fail('找不到這雙鞋', 404)
    }
    await removePhoto(old.photo)
  },

  /** Show a pair on your HOOPER 檔案, or stop showing it. */
  async setShoePublic(me, a) {
    const id = str(a, 'id')
    if (typeof a.isPublic !== 'boolean') throw new Fail('isPublic 不正確')
    const rows = await db()`update shoes set is_public = ${a.isPublic} where id = ${id} and user_id = ${me} returning id`
    if (!rows.length) throw new Fail('找不到這雙鞋', 404)
  },

  async setDefaultShoe(me, a) {
    const id = str(a, 'id')
    const sql = db()
    const [, rows] = await sql.transaction([
      sql`update shoes set is_default = false
          where user_id = ${me} and is_default and id <> ${id}
            and exists(select 1 from shoes where id = ${id} and user_id = ${me})`,
      sql`update shoes set is_default = true where id = ${id} and user_id = ${me} returning id`,
    ])
    if (!rows.length) throw new Fail('找不到這雙鞋', 404)
  },

  async removeShoe(me, a) {
    const id = str(a, 'id')
    const sql = db()
    // Removing the 主戰球鞋 hands it to the oldest remaining pair. Its photo is deleted from Blob storage too.
    const [removed] = await sql.transaction([
      sql`delete from shoes where id = ${id} and user_id = ${me} returning photo`,
      sql`update shoes set is_default = true
          where id = (select id from shoes where user_id = ${me} order by created_at limit 1)
            and not exists(select 1 from shoes where user_id = ${me} and is_default)`,
    ])
    await removePhoto((removed as { photo: unknown }[])[0]?.photo)
  },

  /**
   * 球員卡收藏: keep a finished card. Only its two pictures are sent (never the photos it was made from);
   * they go to Blob storage, the database keeps their URLs. Resolves to the card's id.
   */
  async addCard(me, a) {
    const name = publicStr(a, 'name', { max: 40 })
    const front = cardPicture(a, 'front')
    const back = cardPicture(a, 'back')
    // older app versions send neither
    const team = a.team === undefined ? '' : publicStr(a, 'team', { max: 40 })
    const number = a.number === undefined ? '' : str(a, 'number', { max: 6 })
    if (typeof a.isPublic !== 'boolean') throw new Fail('isPublic 不正確')
    const [{ count }] = await db()`select count(*)::int as count from player_cards where user_id = ${me}`
    if (count >= MAX_CARDS) throw new Fail(`球員卡收藏最多 ${MAX_CARDS} 張，先刪掉幾張再存`)
    const id = newId('pc')
    const [frontUrl, backUrl] = await Promise.all([storePhoto(front, 'cards'), storePhoto(back, 'cards')])
    try {
      await db()`
        insert into player_cards (id, user_id, name, team, number, front, back, is_public)
        values (${id}, ${me}, ${name}, ${team}, ${number}, ${frontUrl}, ${backUrl}, ${a.isPublic})`
    } catch (e) {
      await Promise.all([removePhoto(frontUrl), removePhoto(backUrl)])
      throw e
    }
    return id
  },

  /** Fix a kept card's 名字, 隊名 and 背號 (cards kept before 隊名 / 背號 were saved have neither). */
  async setCardInfo(me, a) {
    const id = str(a, 'id')
    // the first app versions with this send no name: keep it then
    const name = a.name === undefined ? null : publicStr(a, 'name', { max: 40 })
    const team = publicStr(a, 'team', { max: 40 })
    const number = str(a, 'number', { max: 6 })
    const [card] = await db()`
      update player_cards set name = coalesce(${name}, name), team = ${team}, number = ${number}
      where id = ${id} and user_id = ${me} returning id`
    if (!card) throw new Fail('找不到這張卡片', 404)
  },

  /** Show a card on your HOOPER 檔案, or stop showing it. A card taken down after a report stays private. */
  async setCardPublic(me, a) {
    const id = str(a, 'id')
    if (typeof a.isPublic !== 'boolean') throw new Fail('isPublic 不正確')
    const [card] = await db()`select hidden from player_cards where id = ${id} and user_id = ${me}`
    if (!card) throw new Fail('找不到這張卡片', 404)
    if (card.hidden && a.isPublic) throw new Fail('這張卡片因檢舉已被下架，無法公開')
    await db()`update player_cards set is_public = ${a.isPublic} where id = ${id} and user_id = ${me}`
  },

  /** Delete a card, and its pictures from Blob storage. */
  async removeCard(me, a) {
    const id = str(a, 'id')
    const [card] = await db()`delete from player_cards where id = ${id} and user_id = ${me} returning front, back`
    if (!card) throw new Fail('找不到這張卡片', 404)
    await Promise.all([removePhoto(card.front), removePhoto(card.back)])
  },

  /** 檢舉 another player's public card (once per card; reporting again updates the reason). */
  async reportCard(me, a) {
    const id = str(a, 'id')
    const reason = oneOf(a, 'reason', CARD_REPORT_REASONS)
    const sql = db()
    const [card] = await sql`select user_id from player_cards where id = ${id} and is_public and not hidden`
    if (!card) throw new Fail('找不到這張卡片', 404)
    if (card.user_id === me) throw new Fail('不能檢舉自己的卡片')
    await sql`
      insert into card_reports (card_id, reporter_id, reason) values (${id}, ${me}, ${reason})
      on conflict (card_id, reporter_id) do update set reason = excluded.reason, created_at = now()`
  },

  /**
   * 檢舉 another player, from their HOOPER 檔案 or a chat message of theirs (messageId). The message is kept as it was,
   * for 管理後台. The reported player is not told. The admins get a push.
   */
  async reportUser(me, a) {
    const other = await otherUser(a.userId, me)
    const reason = oneOf(a, 'reason', USER_REPORT_REASONS)
    const note = a.note === undefined ? '' : str(a, 'note', { max: 500 })
    const sql = db()
    let messageId: string | null = null
    let messageText = ''
    if (a.messageId !== undefined && a.messageId !== null) {
      messageId = str(a, 'messageId', { min: 1, max: 100 })
      // only a message they sent to me
      const [m] = (await sql`
        select m.kind, m.text, g.title as game, c.name as card from messages m
        left join games g on g.id = m.game_id left join player_cards c on c.id = m.card_id
        where m.id = ${messageId} and m.from_id = ${other} and m.to_id = ${me}`) as { kind: string; text: string; game: string | null; card: string | null }[]
      if (!m) throw new Fail('找不到這則訊息', 404)
      messageText = m.kind === 'game' ? `［球局邀請］${m.game ?? '已取消的球局'}` : m.kind === 'card' ? `［球員卡］${m.card ?? '已刪除的卡片'}` : m.text
    }
    const [recent] = (await sql`
      select count(*)::int as n from user_reports where reporter_id = ${me} and created_at > now() - interval '1 day'`) as { n: number }[]
    if (recent.n >= MAX_USER_REPORTS_PER_DAY) throw new Fail('今天已經送出很多則檢舉了，我們會盡快處理')
    await sql`
      insert into user_reports (id, reporter_id, reported_id, message_id, message_text, reason, note)
      values (${newId('ur')}, ${me}, ${other}, ${messageId}, ${messageText}, ${reason}, ${note})`

    // Awaited: a serverless function may be frozen as soon as it responds. pushTo never throws.
    const names = (await sql`select id, display_name from users where id = any(${[me, other]})`) as { id: string; display_name: string }[]
    const name = (id: string) => names.find((n) => n.id === id)?.display_name ?? '有人'
    await Promise.all(
      admins().filter((id) => id !== me).map((id) =>
        pushTo(id, {
          title: `用戶檢舉・${USER_REPORT_LABEL[reason]}`,
          body: `${name(me)} 檢舉了 ${name(other)}${messageId ? '的訊息' : ''}`,
          url: '/#/admin',
          tag: 'user-report',
        }),
      ),
    )
  },

  /** 聯繫開發者: a suggestion or bug report, kept for 管理後台; the admins get a push. */
  async sendFeedback(me, a) {
    const kind = oneOf(a, 'kind', FEEDBACK_KINDS)
    const body = str(a, 'body', { max: 1000 })
    if (!body) throw new Fail('請寫下你想說的話')
    const device = typeof a.device === 'string' ? a.device.slice(0, 300) : ''
    const sql = db()
    const [recent] = (await sql`
      select count(*)::int as n from feedback where user_id = ${me} and created_at > now() - interval '1 day'`) as { n: number }[]
    if (recent.n >= MAX_FEEDBACK_PER_DAY) throw new Fail('今天已經送出很多則了，謝謝你！明天再來吧')
    await sql`insert into feedback (id, user_id, kind, body, device) values (${newId('fb')}, ${me}, ${kind}, ${body}, ${device})`

    // Awaited: a serverless function may be frozen as soon as it responds. pushTo never throws.
    const [sender] = (await sql`select display_name from users where id = ${me}`) as { display_name: string }[]
    const text = [...body].length > 120 ? [...body].slice(0, 120).join('') + '…' : body
    await Promise.all(
      admins().filter((id) => id !== me).map((id) =>
        pushTo(id, { title: `用戶回饋・${FEEDBACK_LABEL[kind]}`, body: `${sender?.display_name ?? '有人'}：${text}`, url: '/#/admin', tag: 'feedback' }),
      ),
    )
  },

  /**
   * 賽事刊登: an organizer asks for a card on Home's「打個比賽？」. Waits for an admin (管理後台 → 賽事刊登),
   * who gets a push. Only with the organizer's consent to show the title, Slogan and 主視覺 (privacy.html 第五條).
   */
  async submitEvent(me, a) {
    const input = eventInput(a)
    const image = eventImage(a.image)
    if (!image) throw new Fail('請上傳比賽主視覺')

    const sql = db()
    const [recent] = (await sql`
      select count(*) filter (where created_at > now() - interval '1 day')::int as day,
             count(*) filter (where status = 'pending')::int as pending
      from event_listings where user_id = ${me}`) as { day: number; pending: number }[]
    if (recent.pending >= MAX_EVENTS_PENDING) throw new Fail(`你已經有 ${MAX_EVENTS_PENDING} 則刊登在審核中，等審核完再送吧`)
    if (recent.day >= MAX_EVENTS_PER_DAY) throw new Fail('今天已經送出很多則了，明天再來吧')

    const stored = await storePhoto(image, 'events')
    const id = newId('ev')
    const { title, subtitle, tagline1, tagline2, url, organizer, contact, startsOn, endsOn, note } = input
    try {
      await sql`
        insert into event_listings (id, user_id, title, subtitle, tagline1, tagline2, image, url, organizer, contact, starts_on, ends_on, note)
        values (${id}, ${me}, ${title}, ${subtitle}, ${tagline1}, ${tagline2}, ${stored}, ${url}, ${organizer}, ${contact}, ${startsOn}, ${endsOn}, ${note})`
    } catch (e) {
      await removePhoto(stored)
      throw e
    }
    await notifyAdmins(me, '賽事刊登・待審核', `${organizer}：${title}`)
    return id
  },

  /**
   * Change one's own 賽事刊登 that is waiting for review or was 退回修改, and send it for review again.
   * image: a new 主視覺 (data URL), or left out to keep the current one.
   */
  async updateEvent(me, a) {
    const id = str(a, 'id')
    const input = eventInput(a)
    const image = eventImage(a.image)
    const sql = db()
    const [ev] = (await sql`select status, image from event_listings where id = ${id} and user_id = ${me}`) as { status: string; image: string }[]
    if (!ev) throw new Fail('找不到這則刊登', 404)
    if (ev.status !== 'pending' && ev.status !== 'rejected') throw new Fail('這則刊登已經審核完成，不能再修改')

    const stored = image ? await storePhoto(image, 'events') : ev.image
    const { title, subtitle, tagline1, tagline2, url, organizer, contact, startsOn, endsOn, note } = input
    try {
      await sql`
        update event_listings set
          title = ${title}, subtitle = ${subtitle}, tagline1 = ${tagline1}, tagline2 = ${tagline2}, image = ${stored},
          url = ${url}, organizer = ${organizer}, contact = ${contact}, starts_on = ${startsOn}, ends_on = ${endsOn}, note = ${note},
          status = 'pending', consented_at = now()
        where id = ${id} and user_id = ${me}`
    } catch (e) {
      if (image) await removePhoto(stored)
      throw e
    }
    if (image) await removePhoto(ev.image)
    if (ev.status === 'rejected') await notifyAdmins(me, '賽事刊登・已修改重送', `${organizer}：${title}`)
  },

  /** Take back a 賽事刊登 of one's own: one waiting for review, or one on Home (and its 主視覺 with it). */
  async withdrawEvent(me, a) {
    const id = str(a, 'id')
    const [ev] = await db()`delete from event_listings where id = ${id} and user_id = ${me} returning image`
    if (!ev) throw new Fail('找不到這則刊登', 404)
    await removePhoto(ev.image)
  },
}

/** QStash calling back (api/_lib/qstash.ts): 球局倒數 pushed again as its game starts or ends; 球局評分's push. */
async function callback(request: Request): Promise<Response> {
  const body = await request.text()
  if (!(await fromQStash(request, body))) return json({ ok: false, error: '簽章不正確' }, { status: 401 })
  let args: Args
  try {
    args = JSON.parse(body) as Args
  } catch {
    return json({ ok: false, error: '格式錯誤' }, { status: 400 })
  }
  if (args?.type === 'liveTick' && typeof args.gameId === 'string') await updateCountdowns(args.gameId)
  if (args?.type === 'ratePrompt' && typeof args.gameId === 'string') await ratePrompt(args.gameId)
  return json({ ok: true })
}

/** 停權 by an admin (user_reports in 管理後台). */
/** 靜音: which of these players muted their conversation with `from` (no push from it). */
async function mutedBy(toIds: string[], from: string): Promise<Set<string>> {
  try {
    const rows = (await db()`select user_id from thread_settings where other_id = ${from} and muted and user_id = any(${toIds})`) as { user_id: string }[]
    return new Set(rows.map((r) => r.user_id))
  } catch {
    // never let 靜音 stop a message from being sent
    return new Set()
  }
}

async function suspended(me: string): Promise<boolean> {
  try {
    const [u] = (await db()`select suspended_at is not null as s from users where id = ${me}`) as { s: boolean }[]
    return !!u?.s
  } catch (e) {
    // before db/schema.sql added users.suspended_at (undefined_column): nobody is suspended yet
    if ((e as { code?: string }).code === '42703') return false
    throw e
  }
}

export async function POST(request: Request): Promise<Response> {
  if (request.headers.has('upstash-signature')) return callback(request)
  const me = await readSession(request)
  if (!me) return json({ ok: false, error: '尚未登入' }, { status: 401 })

  let args: Args
  try {
    args = (await request.json()) as Args
  } catch {
    return json({ ok: false, error: '格式錯誤' }, { status: 400 })
  }
  // The app left the screen (src/lib/store.tsx): sent as it goes to the background, so answer at once, without the state.
  if (args?.type === 'away') {
    await markAway(me)
    return json({ ok: true })
  }

  // Push subscriptions cover every account signed in on this device (多帳號), and a Live Activity's W / L may report for
  // any of them: those come from the cookie, not the client.
  if (args && (args.type === 'savePushSubscription' || args.type === 'removePushSubscription' || (args.type === 'setResult' && args.userId !== undefined))) {
    args.deviceAccounts = (await readDevice(request)).accounts.map((x) => x.userId)
  }
  const handler = typeof args?.type === 'string' && Object.hasOwn(actions, args.type) ? actions[args.type] : null
  if (!handler) return json({ ok: false, error: '不支援的操作' }, { status: 400 })
  if (!ALLOWED_WHILE_SUSPENDED.has(args.type as string) && (await suspended(me))) {
    return json({ ok: false, error: '你的帳號已被停權，無法進行這個操作。如有疑問，請透過「聯繫開發者」與我們聯絡。' }, { status: 403 })
  }

  try {
    const value = await handler(me, args)
    const state = await loadState(me)
    return json({ ok: true, value, state })
  } catch (e) {
    if (e instanceof Fail) return json({ ok: false, error: e.message }, { status: e.status })
    console.error(e)
    return json({ ok: false, error: '伺服器發生錯誤，請稍後再試' }, { status: 500 })
  }
}
