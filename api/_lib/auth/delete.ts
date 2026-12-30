/**
 * POST /api/auth/delete  { confirm: true }
 *
 * 刪除帳號: removes the signed-in player for good (required for App Store apps that let people sign up).
 * Deleting the users row cascades to everything that points at it (db/schema.sql): their games
 * (including finished ones, with every player's signup and result in them), chat messages both ways,
 * friendships, shoes, cards, playlists, favourite courts, push subscriptions, results, feedback and 賽事刊登.
 * Courts they added stay for everyone, without an owner. The photos they uploaded to Blob storage are
 * deleted too, and with Sign in with Apple the app's access to their Apple ID is revoked. Then it is signed out here; other accounts on this device (多帳號) stay remembered.
 */
import { revokeAppleToken } from '../appleTokens.js'
import { db } from '../db.js'
import { removePhoto } from '../photos.js'
import { notifyPlayers } from '../push.js'
import { addGameNotices } from '../gameNotices.js'
import { countdownOf, endCountdowns, tokensOf } from '../liveActivity.js'
import { deviceCookie, json, readDevice } from '../session.js'

export async function POST(request: Request): Promise<Response> {
  const device = await readDevice(request)
  const me = device.active
  if (!me) return json({ ok: false, error: '尚未登入' }, { status: 401 })

  let body: { confirm?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return json({ ok: false, error: '格式錯誤' }, { status: 400 })
  }
  // Only on purpose: the app asks twice and then sends this.
  if (body.confirm !== true) return json({ ok: false, error: '缺少確認' }, { status: 400 })

  const sql = db()
  let photos: unknown[]
  // 球局已取消: the players of their games still to come hear of it (read before the cascade takes them).
  // From yesterday in Taipei, so a game running past midnight counts.
  const since = new Date(Date.now() + 8 * 3_600_000 - 86_400_000).toISOString().slice(0, 10)
  let cancelled: { user_id: string; game_id: string; title: string; date: string; start_time: string }[] = []
  try {
    cancelled = (await sql`
      select p.user_id, g.id as game_id, g.title, g.date, g.start_time
      from games g join game_players p on p.game_id = g.id
      where g.host_id = ${me} and p.user_id <> ${me} and g.date >= ${since}`) as typeof cancelled
  } catch (e) {
    console.error('deleteAccount: reading games to cancel failed', e)
  }
  // their 球局倒數 (Live Activities) come down as cancelled, as with 取消球局
  const gameIds = [...new Set(cancelled.map((c) => c.game_id))]
  const countdowns = await Promise.all(gameIds.map(async (id) => ({ tokens: await tokensOf(id), state: await countdownOf(id) }))).catch(() => [])
  let appleToken: string | null = null
  try {
    const [u] = (await sql`select apple_refresh_token as t from users where id = ${me}`) as { t: string | null }[]
    appleToken = u?.t ?? null
  } catch (e) {
    console.error('deleteAccount: reading the Apple token failed', e)
  }
  try {
    // Collect the photo URLs first: the cascade takes the rows that hold them.
    const [users, shoes, cards, events] = await sql.transaction([
      sql`select avatar_url from users where id = ${me}`,
      sql`select photo from shoes where user_id = ${me}`,
      sql`select front, back from player_cards where user_id = ${me}`,
      sql`select image from event_listings where user_id = ${me}`,
      sql`delete from users where id = ${me}`,
    ])
    photos = [
      ...users.map((u) => u.avatar_url),
      ...shoes.map((s) => s.photo),
      ...cards.flatMap((c) => [c.front, c.back]),
      ...events.map((e) => e.image),
    ]
  } catch (e) {
    console.error('deleteAccount failed', e)
    return json({ ok: false, error: '刪除帳號時發生錯誤，請稍後再試' }, { status: 500 })
  }

  // Awaited: a serverless function may be frozen as soon as it responds. None of these throw.
  await Promise.all([
    appleToken && revokeAppleToken(appleToken),
    ...photos.map(removePhoto),
    ...countdowns.map((c) => endCountdowns(c.tokens, c.state, true)),
    ...cancelled.flatMap((c) => {
      const when = `${Number(c.date.slice(5, 7))}/${Number(c.date.slice(8))} ${c.start_time}`
      return [
        addGameNotices([c.user_id], c.game_id, 'host_deleted', c.title, when),
        notifyPlayers([c.user_id], { title: '球局已取消', body: `「${c.title}」（${when}）因發起人刪除帳號而取消`, url: '/#/notifications', tag: `game-${c.game_id}` }),
      ]
    }),
  ])

  const rest = device.accounts.filter((a) => a.userId !== me)
  return json({ ok: true }, { headers: { 'set-cookie': deviceCookie(request, null, rest) } })
}
