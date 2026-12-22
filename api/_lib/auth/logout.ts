/**
 * POST /api/auth/logout — signs the active account out of this device.
 * Other accounts remembered here (多帳號) stay signed in, and the next one becomes active:
 * the response says which ({ next: userId }), or { next: null } when none is left.
 */
import { deviceCookie, json, readDevice } from '../session.js'

export async function POST(request: Request): Promise<Response> {
  const { active, accounts } = await readDevice(request)
  const rest = accounts.filter((a) => a.userId !== active)
  const next = rest[0]?.userId ?? null
  return json({ ok: true, next }, { headers: { 'set-cookie': deviceCookie(request, next, rest) } })
}
