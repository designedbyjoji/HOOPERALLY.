/** POST /api/auth/logout — clears the session cookie. */
import { json, sessionCookie } from '../session.js'

export function POST(request: Request): Response {
  return json({ ok: true }, { headers: { 'set-cookie': sessionCookie(request, '', 0) } })
}
