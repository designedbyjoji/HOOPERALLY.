/** GET /api/auth/me — the signed-in user from the session cookie, or 401. */
import { json, readSession } from '../_lib/session.js'

export async function GET(request: Request): Promise<Response> {
  const user = await readSession(request)
  return user ? json({ user }) : json({ user: null }, { status: 401 })
}
