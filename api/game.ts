/**
 * GET /api/game?id=… — one game for people who are not signed in (a shared link or QR code).
 * Only what the game card shows: the game, its court, the host's name and avatar, and how many have
 * joined. Never who joined. Joining still needs an account.
 */
import { db } from './_lib/db.js'
import { json } from './_lib/session.js'

const MS = (col: string) => `(extract(epoch from ${col}) * 1000)::float8`

export async function GET(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get('id')
  if (!id || id.length > 100) return json({ error: '缺少 id' }, { status: 400 })
  try {
    const rows = (await db().query(
      `select g.id, g.title, g.host_id as "hostId", g.court_id as "courtId", g.date,
              g.start_time as "startTime", g.end_time as "endTime", g.intensity, g.capacity, g.fee, g.notes,
              g.is_private as "isPrivate", ${MS('g.created_at')} as "createdAt",
              (select count(*)::int from game_players p where p.game_id = g.id) as joined,
              c.name as "courtName", c.address as "courtAddress", c.lat, c.lng, c.indoor, c.hue,
              u.display_name as "hostName", u.avatar_url as "hostAvatarUrl", u.avatar_hue as "hostAvatarHue"
       from games g
       join courts c on c.id = g.court_id
       left join users u on u.id = g.host_id
       where g.id = $1`,
      [id],
    )) as Record<string, unknown>[]
    const r = rows[0]
    if (!r) return json({ error: '找不到這個球局' }, { status: 404 })
    return json({
      game: {
        id: r.id, title: r.title, hostId: r.hostId, courtId: r.courtId, date: r.date,
        startTime: r.startTime, endTime: r.endTime, intensity: r.intensity, capacity: r.capacity,
        fee: r.fee, notes: r.notes, isPrivate: r.isPrivate, createdAt: r.createdAt,
      },
      joined: r.joined,
      court: { id: r.courtId, name: r.courtName, address: r.courtAddress, lat: r.lat, lng: r.lng, indoor: r.indoor, hue: r.hue },
      host: r.hostName
        ? { id: r.hostId, displayName: r.hostName, avatarUrl: r.hostAvatarUrl ?? undefined, avatarHue: r.hostAvatarHue }
        : null,
    })
  } catch (e) {
    console.error(e)
    return json({ error: '讀取球局失敗' }, { status: 500 })
  }
}
