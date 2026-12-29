/**
 * GET /api/admin — site numbers for the owner only (src/pages/Admin.tsx), the 球員卡 that were 檢舉, and 用戶回饋.
 * POST /api/admin { type: 'hideCard' | 'restoreCard' | 'dismissCard', id } — act on a reported card;
 *                 { type: 'feedbackDone' | 'feedbackOpen', id } — mark a 用戶回饋 handled, or not;
 *                 { type: 'approveEvent' | 'rejectEvent' | 'endEvent', id, note? } — review a 賽事刊登 (the organizer gets a push and
 *                   a 通知); rejectEvent is 退回修改 and needs the note (what to change), which the organizer edits from;
 *                 { type: 'deleteEvent', id } — remove a 賽事刊登 and its 主視覺 for good;
 *                 { type: 'reportDone' | 'reportOpen', id } — mark a 用戶檢舉 handled, or not;
 *                 { type: 'suspendUser' | 'unsuspendUser', id } — 停權 a player (id is the user's), or lift it.
 * Anyone else gets 404, as if the endpoint did not exist.
 * Admins: see api/_lib/admins.ts.
 */
import { db } from './_lib/db.js'
import { json, readSession } from './_lib/session.js'
import { admins } from './_lib/admins.js'
import { pushTo } from './_lib/push.js'
import { removePhoto } from './_lib/photos.js'

export async function GET(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me || !admins().includes(me)) return json({ error: 'Not found' }, { status: 404 })
  try {
    const sql = db()
    // Days and "today" are counted in Taiwan time.
    const [totals, daily, users, reports, feedback, events, userReports] = await sql.transaction([
      sql`select
            (select count(*)::int from users) as users,
            (select count(*)::int from users where provider = 'google') as google,
            (select count(*)::int from users where provider = 'line') as line,
            (select count(*)::int from users where provider = 'apple') as apple,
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
                 u.profile_complete as complete, u.created_at as "createdAt", u.suspended_at is not null as suspended,
                 (select count(*)::int from games g where g.host_id = u.id) as hosted,
                 (select count(*)::int from game_players p where p.user_id = u.id) as joined
          from users u
          order by u.created_at desc`,
      // reported cards, open ones (still shown) first, then the most reported
      sql`select c.id, c.name, c.front, c.back, c.is_public as "isPublic", c.hidden,
                 u.id as "ownerId", u.display_name as "ownerName",
                 count(r.*)::int as reports,
                 jsonb_object_agg(r.reason, 1) as reasons,
                 max(r.created_at) as "lastAt"
          from card_reports r
          join player_cards c on c.id = r.card_id
          join users u on u.id = c.user_id
          group by c.id, u.id
          order by c.hidden, count(r.*) desc, max(r.created_at) desc
          limit 200`,
      // 用戶回饋 (聯繫開發者): open ones first, newest first
      sql`select f.id, f.kind, f.body, f.device, f.done, f.created_at as "createdAt",
                 u.id as "userId", u.display_name as "userName", u.handle, u.avatar_url as avatar
          from feedback f
          join users u on u.id = f.user_id
          order by f.done, f.created_at desc
          limit 300`,
      // 賽事刊登: waiting for review first, then those on Home, newest first
      sql`select e.id, e.title, e.subtitle, e.tagline1, e.tagline2, e.image, e.url, e.organizer, e.contact,
                 to_char(e.starts_on, 'YYYY-MM-DD') as "startsOn", to_char(e.ends_on, 'YYYY-MM-DD') as "endsOn",
                 e.note, e.status, e.admin_note as "adminNote", e.created_at as "createdAt", e.consented_at as "consentedAt",
                 u.id as "userId", u.display_name as "userName", u.handle
          from event_listings e
          join users u on u.id = e.user_id
          order by case e.status when 'pending' then 0 when 'approved' then 1 else 2 end, e.created_at desc
          limit 200`,
      // 用戶檢舉: open ones first, newest first; how often the reported player was reported in all
      sql`select r.id, r.reason, r.note, r.message_text as "messageText", r.message_id is not null as "aboutMessage",
                 r.done, r.created_at as "createdAt",
                 t.id as "reportedId", t.display_name as "reportedName", t.handle as "reportedHandle", t.avatar_url as "reportedAvatar",
                 t.suspended_at is not null as "reportedSuspended",
                 (select count(*)::int from user_reports x where x.reported_id = t.id) as "reportedTimes",
                 f.id as "reporterId", f.display_name as "reporterName"
          from user_reports r
          join users t on t.id = r.reported_id
          left join users f on f.id = r.reporter_id
          order by r.done, r.created_at desc
          limit 300`,
    ])
    return json({ totals: totals[0], daily, users, reports, feedback, events, userReports })
  } catch (e) {
    console.error(e)
    return json({ error: '讀取統計失敗' }, { status: 500 })
  }
}

/**
 * A reported card: hideCard takes it down (off the owner's HOOPER 檔案, and it can't be made public again),
 * restoreCard undoes that (clearing its reports), dismissCard keeps it up and clears its reports.
 */
export async function POST(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me || !admins().includes(me)) return json({ error: 'Not found' }, { status: 404 })
  let body: { type?: unknown; id?: unknown; note?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return json({ ok: false, error: '格式錯誤' }, { status: 400 })
  }
  const id = typeof body.id === 'string' ? body.id : ''
  if (!id) return json({ ok: false, error: '缺少 id' }, { status: 400 })
  try {
    const sql = db()
    if (body.type === 'hideCard') {
      await sql`update player_cards set hidden = true, is_public = false where id = ${id}`
    } else if (body.type === 'restoreCard') {
      // back as it was (private: the owner can make it public again), its reports cleared
      await sql.transaction([
        sql`update player_cards set hidden = false where id = ${id}`,
        sql`delete from card_reports where card_id = ${id}`,
      ])
    } else if (body.type === 'dismissCard') {
      await sql`delete from card_reports where card_id = ${id}`
    } else if (body.type === 'feedbackDone' || body.type === 'feedbackOpen') {
      await sql`update feedback set done = ${body.type === 'feedbackDone'} where id = ${id}`
    } else if (body.type === 'approveEvent' || body.type === 'rejectEvent' || body.type === 'endEvent') {
      const status = { approveEvent: 'approved', rejectEvent: 'rejected', endEvent: 'ended' }[body.type]
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
      if (body.type === 'rejectEvent' && !note) return json({ ok: false, error: '請寫下要修改的地方' }, { status: 400 })
      const [ev] = await sql`
        update event_listings set status = ${status}, admin_note = ${note}, reviewed_at = now()
        where id = ${id} returning user_id, title`
      if (!ev) return json({ ok: false, error: '找不到這則刊登' }, { status: 404 })
      const text = {
        approved: `「${ev.title}」已經刊登在首頁「打個比賽？」`,
        rejected: `「${ev.title}」需要修改後再送出` + (note ? `：${note}` : ''),
        ended: `「${ev.title}」已從首頁下架` + (note ? `：${note}` : ''),
      }[status]!
      // Awaited: a serverless function may be frozen as soon as it responds. pushTo never throws.
      await pushTo(ev.user_id, { title: '賽事刊登', body: text, url: status === 'rejected' ? `/#/me/events/${id}/edit` : '/#/me/events', tag: 'event-listing' })
    } else if (body.type === 'reportDone' || body.type === 'reportOpen') {
      await sql`update user_reports set done = ${body.type === 'reportDone'} where id = ${id}`
    } else if (body.type === 'suspendUser' || body.type === 'unsuspendUser') {
      if (admins().includes(id)) return json({ ok: false, error: '不能停權管理員' }, { status: 400 })
      const suspend = body.type === 'suspendUser'
      const [u] = await sql`
        update users set suspended_at = ${suspend ? new Date().toISOString() : null} where id = ${id} returning id`
      if (!u) return json({ ok: false, error: '找不到這位用戶' }, { status: 404 })
      // their open reports are dealt with
      if (suspend) await sql`update user_reports set done = true where reported_id = ${id}`
    } else if (body.type === 'deleteEvent') {
      const [ev] = await sql`delete from event_listings where id = ${id} returning image`
      if (ev) await removePhoto(ev.image)
    } else {
      return json({ ok: false, error: '不支援的操作' }, { status: 400 })
    }
    return json({ ok: true })
  } catch (e) {
    console.error(e)
    return json({ ok: false, error: '操作失敗' }, { status: 500 })
  }
}
