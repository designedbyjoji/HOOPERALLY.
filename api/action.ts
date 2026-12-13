/**
 * POST /api/action  { type: "...", ...args }
 *
 * Every write the app makes goes through here (one function keeps us well under Vercel's
 * function limit). Each action checks its input and permissions, writes, and the response
 * carries the fresh state so the client needs no second request:
 *   200 { ok: true, value?, state }   ·   4xx { ok: false, error }
 */
import { db, isUniqueViolation, newId, threadKeyOf } from './_lib/db.js'
import { json, readSession } from './_lib/session.js'
import { loadState } from './_lib/state.js'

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

function int(a: Args, k: string, min: number, max: number, message: string): number {
  const v = a[k]
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Fail(message)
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
    title: str(a, 'title', { min: 1, max: 30 }),
    courtId: str(a, 'courtId', { min: 1 }),
    date: str(a, 'date'),
    startTime: str(a, 'startTime'),
    endTime: str(a, 'endTime'),
    intensity: oneOf(a, 'intensity', INTENSITIES),
    capacity: int(a, 'capacity', 2, 30, '人數限制需在 2–30 人之間'),
    fee: int(a, 'fee', 0, 5000, '費用需在 0–5000 之間'),
    notes: str(a, 'notes', { max: 500 }),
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
  displayName: (a) => ['display_name', str(a, 'displayName', { min: 1, max: 20 })],
  handle: (a) => {
    const h = str(a, 'handle')
    if (!/^[a-zA-Z0-9_.]{3,20}$/.test(h)) throw new Fail('用戶帳號需為 3–20 個英數字、底線或點')
    return ['handle', h]
  },
  gender: (a) => ['gender', oneOf(a, 'gender', GENDERS)],
  height: (a) => ['height', int(a, 'height', 120, 230, '請輸入 120–230 之間的身高')],
  weight: (a) => ['weight', int(a, 'weight', 30, 200, '請輸入 30–200 之間的體重')],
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
  avatarHue: (a) => ['avatar_hue', int(a, 'avatarHue', 0, 359, '顏色不正確')],
  showBasicInfo: (a) => {
    if (typeof a.showBasicInfo !== 'boolean') throw new Fail('showBasicInfo 不正確')
    return ['show_basic_info', a.showBasicInfo]
  },
}

/* ---------------- actions ---------------- */

type Handler = (me: string, a: Args) => Promise<unknown>

async function otherUser(id: unknown, me: string): Promise<string> {
  if (typeof id !== 'string' || id === me) throw new Fail('找不到這位球友', 404)
  const rows = await db()`select id from users where id = ${id}`
  if (!rows.length) throw new Fail('找不到這位球友', 404)
  return id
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
  try {
    await db().query(`update users set ${sets.join(', ')} where id = $1`, params)
  } catch (e) {
    if (isUniqueViolation(e, 'users_handle_lower')) throw new Fail('這個用戶帳號已經有人使用')
    throw e
  }
}

const actions: Record<string, Handler> = {
  async completeProfile(me, a) {
    for (const k of ['displayName', 'gender', 'height', 'weight', 'positions', 'intensity']) {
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
        sql`insert into games (id, title, host_id, court_id, date, start_time, end_time, intensity, capacity, fee, notes)
            values (${id}, ${g.title}, ${me}, ${g.courtId}, ${g.date}, ${g.startTime}, ${g.endTime},
                    ${g.intensity}, ${g.capacity}, ${g.fee}, ${g.notes})`,
        sql`insert into game_players (game_id, user_id) values (${id}, ${me})`,
      ])
    } catch (e) {
      if ((e as { code?: string }).code === '23503') throw new Fail('找不到這個球場')
      throw e
    }
    return id
  },

  async updateGame(me, a) {
    const id = str(a, 'id')
    const g = gameInput(a)
    const sql = db()
    const [game] = await sql`
      select host_id, (select count(*)::int from game_players where game_id = ${id}) as players
      from games where id = ${id}`
    if (!game) throw new Fail('找不到這個球局', 404)
    if (game.host_id !== me) throw new Fail('只有發起人可以編輯這個球局', 403)
    if (g.capacity < game.players) throw new Fail(`目前已有 ${game.players} 人報名，人數上限不能更少`)
    await sql`
      update games set title = ${g.title}, court_id = ${g.courtId}, date = ${g.date}, start_time = ${g.startTime},
        end_time = ${g.endTime}, intensity = ${g.intensity}, capacity = ${g.capacity}, fee = ${g.fee}, notes = ${g.notes}
      where id = ${id} and host_id = ${me}`
  },

  async cancelGame(me, a) {
    const id = str(a, 'id')
    const rows = await db()`delete from games where id = ${id} and host_id = ${me} returning id`
    if (!rows.length) throw new Fail('只有發起人可以取消這個球局', 403)
  },

  async joinGame(me, a) {
    const id = str(a, 'id')
    const sql = db()
    // Lock the game row so two people can't take the last spot at the same time.
    const [, , [state]] = await sql.transaction([
      sql`select id from games where id = ${id} for update`,
      sql`insert into game_players (game_id, user_id)
          select g.id, ${me} from games g
          where g.id = ${id} and (select count(*) from game_players p where p.game_id = g.id) < g.capacity
          on conflict do nothing`,
      sql`select exists(select 1 from games where id = ${id}) as found,
                 exists(select 1 from game_players where game_id = ${id} and user_id = ${me}) as joined`,
    ])
    if (!state.found) throw new Fail('找不到這個球局', 404)
    if (!state.joined) throw new Fail('球局已額滿')
  },

  async leaveGame(me, a) {
    const id = str(a, 'id')
    await db()`
      delete from game_players p using games g
      where p.game_id = g.id and g.id = ${id} and p.user_id = ${me} and g.host_id <> ${me}`
  },

  async setResult(me, a) {
    const gameId = str(a, 'gameId')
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
    await db()`
      insert into friendships (pair_key, from_id, to_id, status)
      values (${threadKeyOf(me, to)}, ${me}, ${to}, 'pending')
      on conflict (pair_key) do nothing`
  },

  async acceptFriend(me, a) {
    const from = str(a, 'fromId')
    const rows = await db()`
      update friendships set status = 'accepted'
      where pair_key = ${threadKeyOf(me, from)} and to_id = ${me} and status = 'pending'
      returning pair_key`
    if (!rows.length) throw new Fail('找不到這個好友邀請', 404)
  },

  async removeFriend(me, a) {
    const other = str(a, 'otherId')
    await db()`delete from friendships where pair_key = ${threadKeyOf(me, other)}`
  },

  async sendMessage(me, a) {
    const to = await otherUser(a.toId, me)
    const kind = oneOf(a, 'kind', ['text', 'game'])
    const text = kind === 'text' ? str(a, 'text', { min: 1, max: 1000 }) : ''
    const gameId = kind === 'game' ? str(a, 'gameId', { min: 1 }) : null
    if (gameId) {
      const rows = await db()`select id from games where id = ${gameId}`
      if (!rows.length) throw new Fail('找不到這個球局', 404)
    }
    await db()`
      insert into messages (id, thread_key, from_id, to_id, kind, text, game_id)
      values (${newId('m')}, ${threadKeyOf(me, to)}, ${me}, ${to}, ${kind}, ${text}, ${gameId})`
  },
}

export async function POST(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me) return json({ ok: false, error: '尚未登入' }, { status: 401 })

  let args: Args
  try {
    args = (await request.json()) as Args
  } catch {
    return json({ ok: false, error: '格式錯誤' }, { status: 400 })
  }
  const handler = typeof args?.type === 'string' && Object.hasOwn(actions, args.type) ? actions[args.type] : null
  if (!handler) return json({ ok: false, error: '不支援的操作' }, { status: 400 })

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
