/**
 * GET /api/avatar?id=…&v=… — a profile photo the player uploaded, for signed-in players.
 * Kept out of /api/state (polled every few seconds) so photos are downloaded once and then cached:
 * v (users.avatar_v) changes whenever the photo does, so the URL can be cached for good.
 */
import { db } from './_lib/db.js'
import { readSession } from './_lib/session.js'

export async function GET(request: Request): Promise<Response> {
  const me = await readSession(request)
  if (!me) return new Response('尚未登入', { status: 401 })
  const url = new URL(request.url)
  const id = url.searchParams.get('id')
  const v = url.searchParams.get('v')
  if (!id || !v) return new Response('Not found', { status: 404 })

  const [row] = await db()`select avatar_url from users where id = ${id} and avatar_v = ${v}`
  const m = typeof row?.avatar_url === 'string' ? /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(row.avatar_url) : null
  if (!m) return new Response('Not found', { status: 404 })

  return new Response(Buffer.from(m[2], 'base64'), {
    headers: {
      'content-type': m[1],
      'cache-control': 'private, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  })
}
