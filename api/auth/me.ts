/** GET /api/auth/me — the signed-in user's id from the session cookie, or 401. */
import { json, readSession } from '../_lib/session.js'

export async function GET(request: Request): Promise<Response> {
  const userId = await readSession(request)
  return userId ? json({ userId }) : json({ userId: null }, { status: 401 })
}
